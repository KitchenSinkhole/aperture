import 'server-only';
import { and, asc, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapConnection,
  apMapConnectionLog,
  apMapEvent,
  apMapNote,
  apMapSignature,
  apMapSystem,
  apUser,
  universeType,
  universeWormhole,
} from '@/db/schema';
import { auditSystemTarget, UNKNOWN_SIGNATURE, UNKNOWN_SYSTEM } from '@/lib/map/auditDescribe';
import {
  isOneOf,
  KIND_CLASS,
  selectAuditEvents,
  toAuditRows,
  type StoredAuditEvent,
} from '@/lib/map/auditFeed';
import { isAuditEventId } from '@/lib/map/auditQuery';
import { boundWormholeCodeSql, MAX_AUDIT_JUMPS } from '@/lib/map/connectionDeathSnapshot';
import { readMapSystems, type Tx } from '@/lib/map/mutations/core';
import { isPositionOnlyEvent, parseStoredMapEvent } from '@/lib/map/storedMapEvent';
import type { MapEventKind, MapEventPayload } from '@/lib/realtime/protocol';
import type {
  AuditJump,
  AuditLogActor,
  AuditQueryError,
  AuditTarget,
  AuditTrace,
  AuditTraceConnection,
  AuditTraceEvent,
  AuditTraceJump,
  AuditTraceMoment,
  AuditTracePerson,
  AuditTraceSegment,
  AuditTraceStint,
  AuditTraceType,
} from '@/types';

/** A busy system can have been near tens of thousands of events. */
const MAX_NEARBY_EVENTS = 2000;

/** A row is created this close before its create event, or that event is not its birth. */
const SAME_MOMENT_MS = 60_000;

const TRACE_TYPES: readonly AuditTraceType[] = ['system', 'connection', 'signature', 'note'];

export interface AuditTraceRequest {
  type: AuditTraceType;
  id: bigint;
  /** Events of the signatures linked to a connection. */
  includeSignatures: boolean;
  /** Everything in the end systems of a connection while it lived, or ever in a system. */
  includeNearby: boolean;
}

/** Read `type`, `id`, `signatures` and `nearby`. Any part that cannot be read is an error. */
export function readAuditTraceRequest(
  params: Pick<URLSearchParams, 'get'>,
): { ok: true; request: AuditTraceRequest } | { ok: false; errors: AuditQueryError[] } {
  const errors: AuditQueryError[] = [];
  const typeParam = params.get('type') ?? '';
  const type = TRACE_TYPES.find((known) => known === typeParam);
  if (!type) {
    errors.push({ token: `type=${typeParam}`, message: `Use one of: ${TRACE_TYPES.join(', ')}.` });
  }
  const id = params.get('id') ?? '';
  // Every id in the log is a `bigint`, as an event's is.
  if (!isAuditEventId(id)) errors.push({ token: `id=${id}`, message: 'Not a valid id.' });

  const toggle = (name: string, byDefault: boolean): boolean => {
    const value = params.get(name);
    if (value === null) return byDefault;
    if (value !== 'on' && value !== 'off') {
      errors.push({ token: `${name}=${value}`, message: 'Use on or off.' });
    }
    return value === 'on';
  };
  const includeSignatures = toggle('signatures', true);
  const includeNearby = toggle('nearby', false);

  if (!type || errors.length > 0) return { ok: false, errors };
  return { ok: true, request: { type, id: BigInt(id), includeSignatures, includeNearby } };
}

/** The lifespan of one entity, or null when this map has neither it nor an event of it. */
export async function traceAuditSubject(
  params: AuditTraceRequest & {
    mapId: bigint;
    /** Blackout restricts the viewer: nothing returned may name a pilot or tell of a jump. */
    hideActors: boolean;
  },
  now: Date,
): Promise<AuditTrace | null> {
  const { mapId, type, id, includeSignatures, includeNearby, hideActors } = params;

  // One snapshot, or a change between the reads could make a living entity look gone.
  const { current, own, liveJumps } = await db.transaction(
    async (tx) => {
      const current = await readCurrent(tx, mapId, type, id);
      return {
        current,
        own: await selectAuditEvents(tx)
          .where(and(...subjectEvents(mapId, type, [id])))
          .orderBy(asc(apMapEvent.occurredAt), asc(apMapEvent.id)),
        liveJumps:
          current && type === 'connection' && !hideActors ? await readLiveJumps(tx, id) : null,
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
  if (!current && own.length === 0) return null;

  const ownRows = await toAuditRows(own, hideActors);
  const facts = own.map(toFact);
  const first = own[0];
  const last = own.at(-1);

  const removal = own.findLast(
    (event) => KIND_CLASS[event.kind as MapEventKind].action === 'removed',
  );
  const removalPayload = removal && parseStoredMapEvent(removal.payload, removal.prev);
  const deletion = removalPayload?.kind === 'connection.delete' ? removalPayload : null;

  const createdAt = current?.createdAt ?? (deletion?.bornAt ? new Date(deletion.bornAt) : null);
  const born = bornMoment(own, createdAt);

  const { stints, ending } =
    type === 'system' ? systemStints(own, current) : { stints: [], ending: null };
  let died: AuditTraceMoment | null = null;
  let status: AuditTrace['summary']['status'];
  if (type === 'system') {
    if (ending) died = momentOf(ending);
    status = died ? 'ended' : current?.isOnMap ? 'alive' : 'lost';
  } else {
    if (removal) died = momentOf(removal);
    else if (!current && type === 'signature') died = await diedWithConnection(mapId, own);
    status = died ? 'ended' : current ? 'alive' : 'lost';
  }

  const lifeFrom = earliest([born && new Date(born.at), first?.occurredAt]) ?? now;

  const systemIds = [
    ...new Set([...(current?.systemIds ?? []), ...ownRows.flatMap((row) => row.systemIds)]),
  ].map(BigInt);

  const endedAt = died && new Date(died.at);
  const whileLinked =
    type === 'connection' && (includeSignatures || status === 'lost')
      ? await readLinkedSignatureEvents(mapId, id, systemIds, lifeFrom, endedAt)
      : [];
  const linked = includeSignatures ? whileLinked : [];
  // A connection takes its signatures along, so a lost one was there while they changed.
  const lifeTo =
    endedAt ??
    latest([
      status === 'alive' ? now : null,
      last?.occurredAt,
      ...whileLinked.map((event) => event.occurredAt),
    ]) ??
    now;
  const nearby =
    includeNearby && (type === 'connection' || type === 'system') && systemIds.length > 0
      ? await readNearbyEvents({
          mapId,
          systemIds,
          span: type === 'connection' ? { from: lifeFrom, to: lifeTo } : null,
          except: [...own, ...linked].map((event) => event.id),
        })
      : [];
  const isNearbyCapped = nearby.length > MAX_NEARBY_EVENTS;
  const [linkedRows, nearbyRows] = await Promise.all([
    toAuditRows(linked, hideActors),
    toAuditRows(nearby.slice(0, MAX_NEARBY_EVENTS), hideActors),
  ]);

  const touching: AuditTraceEvent[] = [
    ...ownRows.map((row) => ({ ...row, relation: 'own' as const })),
    ...linkedRows.map((row) => ({ ...row, relation: 'signature' as const })),
  ];
  const events = [
    ...touching,
    ...nearbyRows.map((row) => ({ ...row, relation: 'nearby' as const })),
  ].sort(
    (a, b) =>
      Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || Number(BigInt(a.id) - BigInt(b.id)),
  );

  let connection: AuditTraceConnection | null = null;
  if (type === 'connection') {
    connection = {
      cause: deletion?.cause ?? null,
      isStatic: deletion?.isStatic ?? current?.isStatic ?? null,
      wormholeCode: deletion?.wormholeCode ?? current?.wormholeCode ?? null,
      lanes: stateLanes(facts, lifeFrom, lifeTo),
      ...(hideActors ? { jumpsHidden: true } : await jumpList(removal, liveJumps)),
    };
  }

  return {
    subject: { type, id: id.toString(), targets: current?.targets ?? lastKnownTargets(ownRows) },
    summary: {
      status,
      isHidden: status === 'alive' && current?.isOnMap === false,
      born,
      died,
      livedMs:
        type === 'system' ? stintsLength(stints, status, now) : lifeLength(born, died, status, now),
      changes: touching.length,
    },
    events,
    isNearbyCapped,
    stints,
    connection,
    ...(hideActors ? {} : { people: countPeople(touching, connection?.jumps ?? []) }),
  };
}

/** What the map holds of the subject now. */
interface Current {
  createdAt: Date;
  targets: AuditTarget[];
  /** False for a removed system, its signatures and a dormant connection, whose rows stay. */
  isOnMap: boolean;
  /** `ap_map_system` ids that its nearby and linked events carry. */
  systemIds: string[];
  isStatic?: boolean;
  wormholeCode?: string | null;
}

async function readCurrent(
  tx: Tx,
  mapId: bigint,
  type: AuditTraceType,
  id: bigint,
): Promise<Current | null> {
  switch (type) {
    case 'system': {
      const [row] = await tx
        .select({
          createdAt: apMapSystem.firstAddedAt,
          isOnMap: apMapSystem.visible,
        })
        .from(apMapSystem)
        .where(and(eq(apMapSystem.id, id), eq(apMapSystem.mapId, mapId)));
      if (!row) return null;
      const systemIds = [id.toString()];
      return { ...row, targets: await systemTargets(tx, mapId, systemIds), systemIds };
    }
    case 'connection': {
      const sourceEnd = alias(apMapSystem, 'audit_trace_source');
      const targetEnd = alias(apMapSystem, 'audit_trace_target');
      const [row] = await tx
        .select({
          createdAt: apMapConnection.createdAt,
          confirmedAt: apMapConnection.confirmedAt,
          source: apMapConnection.sourceMapSystemId,
          target: apMapConnection.targetMapSystemId,
          isStatic: apMapConnection.isStatic,
          isSourceVisible: sourceEnd.visible,
          isTargetVisible: targetEnd.visible,
        })
        .from(apMapConnection)
        .innerJoin(sourceEnd, eq(sourceEnd.id, apMapConnection.sourceMapSystemId))
        .innerJoin(targetEnd, eq(targetEnd.id, apMapConnection.targetMapSystemId))
        .where(and(eq(apMapConnection.id, id), eq(apMapConnection.mapId, mapId)));
      if (!row) return null;
      const [bound] = await tx
        .select({ code: boundWormholeCodeSql(universeWormhole.name) })
        .from(apMapSignature)
        .innerJoin(universeWormhole, eq(universeWormhole.typeId, apMapSignature.typeId))
        .where(eq(apMapSignature.mapConnectionId, id));
      const systemIds = [row.source.toString(), row.target.toString()];
      return {
        createdAt: row.createdAt,
        // As the map loads it: removing an end unconfirms only a wormhole.
        isOnMap: row.confirmedAt !== null && row.isSourceVisible && row.isTargetVisible,
        isStatic: row.isStatic,
        wormholeCode: bound?.code ?? null,
        systemIds,
        targets: await systemTargets(tx, mapId, systemIds),
      };
    }
    case 'signature': {
      const [row] = await tx
        .select({
          createdAt: apMapSignature.createdAt,
          sigId: apMapSignature.sigId,
          mapSystemId: apMapSignature.mapSystemId,
          isOnMap: apMapSystem.visible,
        })
        .from(apMapSignature)
        .innerJoin(apMapSystem, eq(apMapSystem.id, apMapSignature.mapSystemId))
        .where(and(eq(apMapSignature.id, id), eq(apMapSystem.mapId, mapId)));
      if (!row) return null;
      const systemIds = [row.mapSystemId.toString()];
      return {
        createdAt: row.createdAt,
        isOnMap: row.isOnMap,
        systemIds,
        targets: [
          { kind: 'signature', label: row.sigId },
          ...(await systemTargets(tx, mapId, systemIds)),
        ],
      };
    }
    case 'note': {
      const [row] = await tx
        .select({ createdAt: apMapNote.createdAt, title: apMapNote.title })
        .from(apMapNote)
        .where(and(eq(apMapNote.id, id), eq(apMapNote.mapId, mapId)));
      if (!row) return null;
      return {
        createdAt: row.createdAt,
        isOnMap: true,
        systemIds: [],
        targets: [{ kind: 'title', label: row.title }],
      };
    }
    default:
      return type satisfies never;
  }
}

/** The chips of systems as they are tagged now. */
async function systemTargets(tx: Tx, mapId: bigint, ids: string[]): Promise<AuditTarget[]> {
  const [map] = await tx
    .select({ tagScheme: apMap.tagScheme })
    .from(apMap)
    .where(eq(apMap.id, mapId));
  const systems = await readMapSystems(tx, ids);
  return ids.map((id) => {
    const system = systems.get(id);
    return system
      ? auditSystemTarget(system, system.tag, map?.tagScheme)
      : { kind: 'system', label: UNKNOWN_SYSTEM };
  });
}

const kindsOf = (type: AuditTraceType): MapEventKind[] =>
  (Object.keys(KIND_CLASS) as MapEventKind[]).filter((kind) => KIND_CLASS[kind].type === type);

/** Ids repeat across types, so the kind is part of what names a subject. */
function subjectEvents(mapId: bigint, type: AuditTraceType, ids: bigint[]): SQL[] {
  return [
    eq(apMapEvent.mapId, mapId),
    isOneOf(apMapEvent.subjectId, ids),
    inArray(apMapEvent.kind, kindsOf(type)),
  ];
}

const momentOf = (event: StoredAuditEvent): AuditTraceMoment => ({
  at: event.occurredAt.toISOString(),
  eventId: event.id.toString(),
});

/**
 * The first create event, unless the row is clearly older: a later create event only
 * puts an existing entity back on the map, and its birth may not be in the log.
 */
function bornMoment(own: StoredAuditEvent[], createdAt: Date | null): AuditTraceMoment | null {
  const creation = own.find((event) => KIND_CLASS[event.kind as MapEventKind].action === 'added');
  const isBirth =
    creation &&
    (!createdAt || creation.occurredAt.getTime() - createdAt.getTime() < SAME_MOMENT_MS);
  if (isBirth) return momentOf(creation);
  return createdAt && { at: createdAt.toISOString(), eventId: null };
}

/**
 * Each time the system was on the map, and the removal that ended the last one, null while
 * it is there. Adding a system that is on the map or removing one that is off it records
 * the event again, which changes nothing.
 */
function systemStints(
  own: StoredAuditEvent[],
  current: Current | null,
): { stints: AuditTraceStint[]; ending: StoredAuditEvent | null } {
  const stints: AuditTraceStint[] = [];
  let open: AuditTraceStint | null = null;
  let ending: StoredAuditEvent | null = null;
  for (const event of own) {
    const at = event.occurredAt.toISOString();
    if (event.kind === 'system.added' && !open) {
      open = { from: at, to: null };
      stints.push(open);
      ending = null;
    } else if (event.kind === 'system.removed' && !ending) {
      if (open) open.to = at;
      else stints.push({ from: null, to: at });
      open = null;
      ending = event;
    }
  }
  if (!open && current?.isOnMap) {
    stints.push({ from: null, to: null });
    ending = null;
  }
  return { stints, ending };
}

function stintsLength(
  stints: AuditTraceStint[],
  status: AuditTrace['summary']['status'],
  now: Date,
): number | null {
  let sum = 0;
  for (const [index, { from, to }] of stints.entries()) {
    const isCurrent = index === stints.length - 1 && status === 'alive';
    if (from === null || (to === null && !isCurrent)) return null;
    sum += Math.max(0, (to === null ? now.getTime() : Date.parse(to)) - Date.parse(from));
  }
  return stints.length > 0 ? sum : null;
}

function lifeLength(
  born: AuditTraceMoment | null,
  died: AuditTraceMoment | null,
  status: AuditTrace['summary']['status'],
  now: Date,
): number | null {
  if (!born || status === 'lost') return null;
  return Math.max(0, (died ? Date.parse(died.at) : now.getTime()) - Date.parse(born.at));
}

type StoredPayload = {
  mapConnectionId?: string | null;
  snapshot?: { mapConnectionId?: string | null } | null;
} & Record<string, unknown>;

/** The connection a signature is linked to after an event, undefined when it does not say. */
function linkAfter(event: StoredAuditEvent): string | null | undefined {
  const payload = event.payload as StoredPayload;
  return payload.mapConnectionId !== undefined
    ? payload.mapConnectionId
    : payload.snapshot?.mapConnectionId;
}

/** A collapsing connection takes its signatures along, with no event of their own. */
async function diedWithConnection(
  mapId: bigint,
  own: StoredAuditEvent[],
): Promise<AuditTraceMoment | null> {
  const link = own.map(linkAfter).findLast((connectionId) => connectionId !== undefined);
  if (!link) return null;
  const [collapse] = await selectAuditEvents()
    .where(
      and(
        ...subjectEvents(mapId, 'connection', [BigInt(link)]),
        eq(apMapEvent.kind, 'connection.delete'),
      ),
    )
    .limit(1);
  return collapse ? momentOf(collapse) : null;
}

/**
 * Events of every signature that was linked to the connection, from its scan until it was
 * last unlinked, so that what it led to afterwards stays out.
 */
async function readLinkedSignatureEvents(
  mapId: bigint,
  connectionId: bigint,
  ends: bigint[],
  from: Date,
  to: Date | null,
): Promise<StoredAuditEvent[]> {
  const link = connectionId.toString();
  const untilEnd = to ? [lte(apMapEvent.occurredAt, to)] : [];
  const linking = await db
    .selectDistinct({ id: apMapEvent.subjectId })
    .from(apMapEvent)
    .where(
      and(
        eq(apMapEvent.mapId, mapId),
        inArray(apMapEvent.kind, kindsOf('signature')),
        // A link names a system at either end, and happens within the connection's life.
        sql`${apMapEvent.systemIds} && ${sql.param(ends.map(String))}::bigint[]`,
        gte(apMapEvent.occurredAt, new Date(from.getTime() - SAME_MOMENT_MS)),
        ...untilEnd,
        sql`coalesce(${apMapEvent.payload} ->> 'mapConnectionId', ${apMapEvent.payload} #>> '{snapshot,mapConnectionId}') = ${link}`,
      ),
    );
  const signatureIds = linking.flatMap(({ id }) => (id === null ? [] : [id]));
  if (signatureIds.length === 0) return [];

  const events = await selectAuditEvents()
    .where(and(...subjectEvents(mapId, 'signature', signatureIds), ...untilEnd))
    .orderBy(asc(apMapEvent.occurredAt), asc(apMapEvent.id));
  const bySignature = Map.groupBy(events, (event) => (event.payload as StoredPayload).id);
  return [...bySignature.values()].flatMap((ofOne) => {
    let isLinked = false;
    let end = 0;
    ofOne.forEach((event, index) => {
      const after = linkAfter(event);
      const wasLinked = isLinked;
      if (after !== undefined) isLinked = after === link;
      if (wasLinked || isLinked) end = index + 1;
    });
    return ofOne.slice(0, end);
  });
}

/** Events touching the systems, newest first, one more than the cap when there are more. */
function readNearbyEvents(params: {
  mapId: bigint;
  systemIds: bigint[];
  span: { from: Date; to: Date } | null;
  except: bigint[];
}): Promise<StoredAuditEvent[]> {
  const { mapId, systemIds, span, except } = params;
  return selectAuditEvents()
    .where(
      and(
        eq(apMapEvent.mapId, mapId),
        sql`${apMapEvent.systemIds} && ${sql.param(systemIds.map(String))}::bigint[]`,
        sql`not ${isPositionOnlyEvent}`,
        sql`${apMapEvent.id} <> all(${sql.param(except.map(String))}::bigint[])`,
        ...(span
          ? [gte(apMapEvent.occurredAt, span.from), lte(apMapEvent.occurredAt, span.to)]
          : []),
      ),
    )
    .orderBy(desc(apMapEvent.occurredAt), desc(apMapEvent.id))
    .limit(MAX_NEARBY_EVENTS + 1);
}

/** The chips of the latest row that knows them all, or of the latest row. */
function lastKnownTargets(rows: { targets: AuditTarget[] }[]): AuditTarget[] {
  const known = rows.findLast(({ targets }) =>
    targets.every(({ label }) => label !== UNKNOWN_SYSTEM && label !== UNKNOWN_SIGNATURE),
  );
  return (known ?? rows.at(-1))?.targets ?? [];
}

// --- State lanes -----------------------------------------------------------

interface Fact {
  at: Date;
  payload: MapEventPayload | null;
  prev: StoredAuditEvent['prev'];
  /** Whether the event itself states the field, rather than the reader filling it in. */
  states: (field: string) => boolean;
}

function toFact(event: StoredAuditEvent): Fact {
  const stored = event.payload;
  return {
    at: event.occurredAt,
    payload: parseStoredMapEvent(stored, event.prev),
    prev: event.prev,
    states: (field) => typeof stored === 'object' && stored !== null && field in stored,
  };
}

/** The mass, EOL and rolling state as the create events and updates state them. */
function stateLanes(facts: Fact[], from: Date, to: Date): AuditTraceConnection['lanes'] {
  const stating = facts.flatMap(({ at, payload, prev, states }) =>
    payload?.kind === 'connection.create' || payload?.kind === 'connection.update'
      ? [{ at, payload, prev, states }]
      : [],
  );
  return {
    mass: foldLane(
      stating.map(({ at, payload, prev, states }) => ({
        at,
        value: states('massStatus') ? payload.massStatus : undefined,
        before: prev?.mass,
      })),
      from,
      to,
    ),
    eol: foldLane(
      stating.map(({ at, payload, prev, states }) => ({
        at,
        value:
          states('eolStage') && payload.eolStage !== undefined
            ? {
                stage: payload.eolStage,
                isEstimated: payload.eolSource === 'auto' && payload.eolStage !== 'none',
              }
            : undefined,
        before: prev?.eol === undefined ? undefined : { stage: prev.eol, isEstimated: false },
      })),
      from,
      to,
    ),
    rolling: foldLane(
      stating.map(({ at, payload, prev, states }) => ({
        at,
        value: states('isRolling') ? payload.isRolling : undefined,
        before: prev?.rolling,
      })),
      from,
      to,
    ),
  };
}

/**
 * Segments that tile `from` to `to`. Time before the first stated value has the value
 * that the first change recorded as its previous one, else null.
 */
function foldLane<V>(
  facts: { at: Date; value?: V; before?: V }[],
  from: Date,
  to: Date,
): AuditTraceSegment<V>[] {
  const points: { at: number; value: V | null }[] = [{ at: from.getTime(), value: null }];
  for (const { at, value, before } of facts) {
    const current = points.at(-1)!;
    if (value === undefined) continue;
    if (current.value === null && before !== undefined) current.value = before;
    points.push({ at: Math.max(at.getTime(), current.at), value });
  }
  const segments: AuditTraceSegment<V>[] = [];
  points.forEach(({ at, value }, index) => {
    const end = points[index + 1]?.at ?? to.getTime();
    if (end <= at) return;
    const previous = segments.at(-1);
    const until = new Date(end).toISOString();
    if (previous && JSON.stringify(previous.value) === JSON.stringify(value)) previous.to = until;
    else segments.push({ value, from: new Date(at).toISOString(), to: until });
  });
  return segments;
}

// --- Jumps and people ------------------------------------------------------

/** The jumps of a connection, from its `connection.delete` event if it has one. */
async function jumpList(
  removal: StoredAuditEvent | undefined,
  live: AuditJump[] | null,
): Promise<Pick<AuditTraceConnection, 'jumps' | 'isJumpListCapped'>> {
  const stored = removal ? await readStoredJumps(removal) : live;
  return {
    jumps: stored && (await nameJumps(stored)),
    isJumpListCapped: !!removal && (stored?.length ?? 0) >= MAX_AUDIT_JUMPS,
  };
}

async function readLiveJumps(tx: Tx, connectionId: bigint): Promise<AuditJump[]> {
  const rows = await tx
    .select({
      characterId: apMapConnectionLog.characterId,
      shipTypeId: apMapConnectionLog.shipTypeId,
      mass: apMapConnectionLog.mass,
      jumpedAt: apMapConnectionLog.jumpedAt,
    })
    .from(apMapConnectionLog)
    .where(eq(apMapConnectionLog.connectionId, connectionId))
    .orderBy(desc(apMapConnectionLog.jumpedAt), desc(apMapConnectionLog.id));
  return rows.map((row) => ({
    c: row.characterId?.toString() ?? null,
    s: row.shipTypeId,
    m: Number(row.mass),
    t: row.jumpedAt.toISOString(),
  }));
}

/** The jumps a `connection.delete` event kept, or null when it kept none to know of. */
async function readStoredJumps(event: StoredAuditEvent): Promise<AuditJump[] | null> {
  const [row] = await db
    .select({ jumps: sql<AuditJump[] | null>`${apMapEvent.audit} -> 'jumps'` })
    .from(apMapEvent)
    .where(and(eq(apMapEvent.id, event.id), eq(apMapEvent.occurredAt, event.occurredAt)));
  return row?.jumps ?? null;
}

/** Jumps oldest first, from a list newest first. */
async function nameJumps(jumps: AuditJump[]): Promise<AuditTraceJump[]> {
  const shipIds = [...new Set(jumps.flatMap(({ s }) => (s === null ? [] : [s])))];
  const pilotIds = [...new Set(jumps.flatMap(({ c }) => (c === null ? [] : [c])))].map(BigInt);
  const [ships, pilots] = await Promise.all([
    shipIds.length > 0
      ? db
          .select({ id: universeType.id, name: universeType.name })
          .from(universeType)
          .where(inArray(universeType.id, shipIds))
      : [],
    readPilots(pilotIds),
  ]);
  const shipNames = new Map(ships.map(({ id, name }) => [id, name]));
  return jumps.toReversed().map(({ c, s, m, t }) => ({
    at: t,
    massKg: m,
    shipName: (s !== null && shipNames.get(s)) || null,
    pilot: (c !== null && pilots.get(c)) || null,
  }));
}

/** Each character with the main of its account as of now, as the log attributes events. */
async function readPilots(ids: bigint[]): Promise<Map<string, AuditLogActor>> {
  if (ids.length === 0) return new Map();
  const main = alias(apCharacter, 'audit_trace_main');
  const rows = await db
    .select({ id: apCharacter.id, name: apCharacter.name, mainId: main.id, mainName: main.name })
    .from(apCharacter)
    .innerJoin(apUser, eq(apUser.id, apCharacter.userId))
    .leftJoin(main, eq(main.id, apUser.mainCharacterId))
    .where(isOneOf(apCharacter.id, ids));
  return new Map(
    rows.map((row) => [
      row.id.toString(),
      {
        mainId: (row.mainId ?? row.id).toString(),
        mainName: row.mainName ?? row.name,
        actingId: row.id.toString(),
        actingName: row.name,
      },
    ]),
  );
}

const PERSON_ORDER: Record<AuditTracePerson['who'], number> = {
  pilot: 0,
  deleted: 1,
  unknown: 2,
  automation: 3,
};

function countPeople(events: AuditTraceEvent[], jumps: AuditTraceJump[]): AuditTracePerson[] {
  const people = new Map<string, AuditTracePerson>();
  const count = (
    actor: AuditLogActor | null | undefined,
    nobody: Exclude<AuditTracePerson['who'], 'pilot'>,
    what: 'changes' | 'jumps',
  ) => {
    const key = actor?.mainId ?? nobody;
    const person = people.get(key) ?? {
      who: actor ? ('pilot' as const) : nobody,
      mainId: actor?.mainId ?? null,
      mainName: actor?.mainName ?? null,
      changes: 0,
      jumps: 0,
    };
    person[what] += 1;
    people.set(key, person);
  };
  for (const { actor, source } of events) {
    count(actor, source === 'automation' ? 'automation' : 'deleted', 'changes');
  }
  for (const { pilot } of jumps) count(pilot, 'unknown', 'jumps');
  return [...people.values()].sort(
    (a, b) =>
      PERSON_ORDER[a.who] - PERSON_ORDER[b.who] ||
      b.changes - a.changes ||
      b.jumps - a.jumps ||
      (a.mainName ?? '').localeCompare(b.mainName ?? ''),
  );
}

const definedTimes = (times: (Date | null | undefined)[]) =>
  times.flatMap((time) => (time ? [time.getTime()] : []));
function earliest(times: (Date | null | undefined)[]): Date | null {
  const defined = definedTimes(times);
  return defined.length > 0 ? new Date(Math.min(...defined)) : null;
}
function latest(times: (Date | null | undefined)[]): Date | null {
  const defined = definedTimes(times);
  return defined.length > 0 ? new Date(Math.max(...defined)) : null;
}
