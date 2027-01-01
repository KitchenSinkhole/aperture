// No `import 'server-only'`: `scripts/audit-backfill.ts` runs this under bare tsx.
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMap, apMapEvent } from '@/db/schema';
import { auditSystemIds } from '@/lib/map/auditDescribe';
import { eventAuditColumns, readMapSystems } from '@/lib/map/mutations/core';
import { isPositionOnlyEvent, parseStoredMapEvent } from '@/lib/map/storedMapEvent';
import type { MapEventPayload } from '@/lib/realtime/protocol';
import type { AuditExtras, AuditPrev } from '@/types';

const DEFAULT_BATCH_SIZE = 1000;

export type AuditBackfillTotals = {
  /** Events read. Position-only updates are never read. */
  scanned: number;
  /** Events whose audit columns were written. */
  updated: number;
  /** Events whose payload no known schema reads, by kind. */
  rejected: Record<string, number>;
};

export type AuditBackfillOptions = {
  /** Limit the run to these maps. All maps when omitted. */
  mapIds?: bigint[];
  /** Events read, and at most written, per round trip. */
  batchSize?: number;
  /** Called after every batch with the running totals. */
  onProgress?: (progress: { mapId: bigint; totals: AuditBackfillTotals }) => void;
};

/**
 * Bring the audit columns of every stored event in line with its payload and its
 * subject's history. Walks each map's events oldest first, because an event's
 * previous values are what the subject's earlier events left behind, and writes only
 * the rows that differ, one statement per batch. An interrupted run is resumed by
 * running it again.
 *
 * Writes only the five audit columns, and keeps whatever `audit` already holds.
 */
export async function runAuditBackfill(
  options: AuditBackfillOptions = {},
): Promise<AuditBackfillTotals> {
  const { batchSize = DEFAULT_BATCH_SIZE, onProgress } = options;
  const totals: AuditBackfillTotals = { scanned: 0, updated: 0, rejected: {} };
  const mapIds =
    options.mapIds ??
    (await db.select({ id: apMap.id }).from(apMap).orderBy(asc(apMap.id))).map((m) => m.id);

  for (const mapId of mapIds) {
    const history = new SubjectHistory();
    let after: Cursor | null = null;
    for (;;) {
      const events = await readBatch(mapId, after, batchSize);
      const last = events.at(-1);
      if (!last) break;
      totals.updated += await fillBatch(mapId, events, history, totals.rejected);
      totals.scanned += events.length;
      after = last;
      onProgress?.({ mapId, totals });
      if (events.length < batchSize) break;
    }
  }
  return totals;
}

/** `at` is the exact `occurred_at` as text: a JS `Date` would drop its microseconds. */
type Cursor = { id: bigint; at: string };

type StoredEvent = Awaited<ReturnType<typeof readBatch>>[number];

function readBatch(mapId: bigint, after: Cursor | null, limit: number) {
  return db
    .select({
      id: apMapEvent.id,
      at: sql<string>`${apMapEvent.occurredAt}::text`,
      occurredAt: apMapEvent.occurredAt,
      kind: apMapEvent.kind,
      payload: apMapEvent.payload,
      subjectId: apMapEvent.subjectId,
      systemIds: apMapEvent.systemIds,
      changed: apMapEvent.changed,
      searchText: apMapEvent.searchText,
      audit: apMapEvent.audit,
    })
    .from(apMapEvent)
    .where(
      and(
        eq(apMapEvent.mapId, mapId),
        sql`not ${isPositionOnlyEvent}`,
        // The first clause repeats part of the second so partitions can be pruned.
        after
          ? sql`${apMapEvent.occurredAt} >= ${after.at}::timestamptz and (${apMapEvent.occurredAt}, ${apMapEvent.id}) > (${after.at}::timestamptz, ${after.id}::bigint)`
          : undefined,
      ),
    )
    .orderBy(asc(apMapEvent.occurredAt), asc(apMapEvent.id))
    .limit(limit);
}

type FilledRow = {
  id: string;
  occurred_at: string;
  subject_id: string | null;
  system_ids: string[];
  changed: string[];
  search_text: string;
  /** What to add to `audit`. */
  extras: Pick<AuditExtras, 'prev' | 'tags'> | null;
};

/** Write the batch's rows whose columns differ. Returns how many there were. */
async function fillBatch(
  mapId: bigint,
  events: StoredEvent[],
  history: SubjectHistory,
  rejected: Record<string, number>,
): Promise<number> {
  const readable = events.map((event) => {
    const { prev: recorded, tags: recordedTags } = (event.audit ?? {}) as AuditExtras;
    const payload = parseStoredMapEvent(event.payload, recorded);
    if (!payload) {
      history.forget(event.kind, event.payload);
      return { event, payload };
    }
    // Previous values recorded at commit time were read from the row itself.
    const folded = history.advance(payload, event.payload as MapEventPayload);
    const foldedPrev = !recorded && Object.keys(folded).length > 0 ? folded : undefined;
    const prev = recorded ?? foldedPrev;
    const foldedTags = recordedTags ? undefined : history.tagsOf(auditSystemIds(payload, prev));
    return { event, payload, prev, tags: recordedTags ?? foldedTags, foldedPrev, foldedTags };
  });

  const systems = await readMapSystems(
    db,
    new Set(readable.flatMap(({ payload, prev }) => (payload ? auditSystemIds(payload, prev) : []))),
  );

  const rows: FilledRow[] = [];
  for (const { event, payload, prev, tags, foldedPrev, foldedTags } of readable) {
    const key = { id: event.id.toString(), occurred_at: event.at };
    if (!payload) {
      rejected[event.kind] = (rejected[event.kind] ?? 0) + 1;
      // Text already there was rendered while the payload was still readable.
      if (event.searchText === null) {
        rows.push({
          ...key,
          subject_id: null,
          system_ids: [],
          changed: [],
          search_text: event.kind,
          extras: null,
        });
      }
      continue;
    }
    const { occurredAt } = event;
    const columns = eventAuditColumns({ payload, occurredAt, prev, tags, systems });
    if (!columns) continue;
    const isCurrent =
      !foldedPrev &&
      !foldedTags &&
      event.subjectId === columns.subjectId &&
      event.searchText === columns.searchText &&
      event.systemIds.join() === columns.systemIds.join() &&
      event.changed.join() === columns.changed.join();
    if (isCurrent) continue;
    rows.push({
      ...key,
      subject_id: columns.subjectId?.toString() ?? null,
      system_ids: columns.systemIds.map(String),
      changed: columns.changed,
      search_text: columns.searchText,
      extras: foldedPrev || foldedTags ? { prev: foldedPrev, tags: foldedTags } : null,
    });
  }
  if (rows.length === 0) return 0;

  // The range on `occurred_at` lets partitions be pruned.
  await db.execute(sql`
    UPDATE ap_map_event e
    SET subject_id = v.subject_id,
        system_ids = v.system_ids,
        changed = v.changed,
        search_text = v.search_text,
        audit = CASE
          WHEN v.extras IS NULL THEN e.audit
          ELSE coalesce(e.audit, '{}'::jsonb) || v.extras
        END
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS v(
      id bigint, occurred_at timestamptz, subject_id bigint, system_ids bigint[],
      changed text[], search_text text, extras jsonb
    )
    WHERE e.id = v.id
      AND e.occurred_at = v.occurred_at
      AND e.map_id = ${mapId}
      AND e.occurred_at BETWEEN ${events[0]!.at}::timestamptz AND ${events.at(-1)!.at}::timestamptz
  `);
  return rows.length;
}

/**
 * The last known value of every audited field, per subject of one map. A field no
 * event has stated is absent, so an update to it yields no previous value.
 */
class SubjectHistory {
  private readonly subjects = new Map<string, AuditPrev>();

  /**
   * Take in the next event and return the previous values it replaced. `stored` is
   * the raw payload: `payload` can hold placeholders for fields it never stated. Only
   * create events and snapshots do; a `system.updated` is read from `payload`, which
   * leaves out a null rally that was never written to the system.
   */
  advance(payload: MapEventPayload, stored: MapEventPayload): AuditPrev {
    const subject = subjectKey(payload.kind, payload);
    const known = this.subjects.get(subject) ?? {};
    let prev: AuditPrev = {};

    switch (payload.kind) {
      case 'system.updated':
      case 'connection.update':
      case 'signature.update':
      case 'note.updated':
      case 'map.update':
        prev = replacedValues(known, statedValues(payload));
        break;
      case 'connection.delete':
      case 'signature.delete':
      case 'note.deleted':
        this.subjects.delete(subject);
        return prev;
      default:
        break;
    }

    const stated = statedValues(payload.kind === 'system.updated' ? payload : stored);
    if (payload.kind === 'signature.update' && payload.snapshot) {
      // The whole row after the update, so it also settles fields no event had stated.
      const { snapshot } = stored as typeof payload;
      Object.assign(stated, { ...signatureValues(snapshot!), ...stated });
    }
    if (Object.keys(stated).length > 0) this.subjects.set(subject, merge(known, stated));
    return prev;
  }

  /** The known tags of these systems by id, undefined when there are none. */
  tagsOf(mapSystemIds: string[]): AuditExtras['tags'] {
    const tagged = mapSystemIds.flatMap((id) => {
      const tag = this.subjects.get(`system:${id}`)?.tag;
      return tag ? [[id, tag] as const] : [];
    });
    return tagged.length > 0 ? Object.fromEntries(tagged) : undefined;
  }

  /** An unreadable event may have changed anything about its subject. */
  forget(kind: string, payload: unknown): void {
    const id = (payload as { id?: unknown } | null)?.id;
    if (typeof id === 'string') {
      this.subjects.delete(subjectKey(kind, { id }));
      return;
    }
    const type = subjectKey(kind, {});
    for (const key of this.subjects.keys()) if (key.startsWith(type)) this.subjects.delete(key);
  }
}

function subjectKey(kind: string, payload: object): string {
  return `${kind.slice(0, kind.indexOf('.'))}:${'id' in payload ? payload.id : ''}`;
}

/** The known values among the fields an update states, by field. */
function replacedValues(known: AuditPrev, stated: AuditPrev): AuditPrev {
  const prev: AuditPrev = {};
  const copy = <K extends keyof AuditPrev>(key: K) => {
    const value = known[key];
    if (value !== undefined) prev[key] = value;
  };
  for (const key of Object.keys(stated) as (keyof AuditPrev)[]) copy(key);
  if (stated.bubble) assignKnown(prev, 'bubble', known.bubble, stated.bubble);
  if (stated.settings) assignKnown(prev, 'settings', known.settings, stated.settings);
  // A title rides every note update, and a recorded previous one means a rename.
  if (prev.title === stated.title) delete prev.title;
  return prev;
}

/** Keep only the sub-keys of a composite field that the update states and history knows. */
function assignKnown<K extends 'bubble' | 'settings'>(
  prev: AuditPrev,
  key: K,
  known: AuditPrev[K],
  stated: NonNullable<AuditPrev[K]>,
): void {
  const entries = Object.entries(known ?? {}).filter(
    ([name, value]) => name in stated && value !== undefined,
  );
  if (entries.length > 0) prev[key] = Object.fromEntries(entries) as AuditPrev[K];
  else delete prev[key];
}

function merge(known: AuditPrev, stated: AuditPrev): AuditPrev {
  const next = { ...known, ...stated };
  if (stated.bubble) next.bubble = { ...known.bubble, ...stated.bubble };
  if (stated.settings) next.settings = { ...known.settings, ...stated.settings };
  return next;
}

/**
 * The audited fields an event states itself, by canonical key (a signature update's
 * snapshot is not part of the edit). A key holding undefined was
 * set to something the payload does not identify, so what was known no longer holds.
 */
function statedValues(ev: MapEventPayload): AuditPrev {
  const stated: AuditPrev = {};
  switch (ev.kind) {
    case 'system.added':
    case 'system.updated':
      if (ev.status !== undefined) stated.status = ev.status;
      if (ev.alias !== undefined) stated.alias = ev.alias;
      if (ev.tag !== undefined) stated.tag = ev.tag;
      // Map imports once overwrote the note of a system already on the map with an
      // added event that left it out, so an add without the key makes it unknown.
      if (ev.intelNotes !== undefined || ev.kind === 'system.added') stated.intel = ev.intelNotes;
      if (ev.locked !== undefined) stated.locked = ev.locked;
      if (ev.rallyAt !== undefined) stated.rally = ev.rallyAt;
      break;
    case 'connection.create':
    case 'connection.update':
      if (ev.scope !== undefined) stated.scope = ev.scope;
      if (ev.massStatus !== undefined) stated.mass = ev.massStatus;
      if (ev.jumpMassClass !== undefined) stated.size = ev.jumpMassClass;
      if (ev.eolStage !== undefined) stated.eol = ev.eolStage;
      if (ev.isRolling !== undefined) stated.rolling = ev.isRolling;
      if (ev.preserveMass !== undefined) stated.preserve_mass = ev.preserveMass;
      if (ev.isStatic !== undefined) stated.static = ev.isStatic;
      if (ev.sourceBubbled !== undefined) stated.bubble = { source: ev.sourceBubbled };
      if (ev.targetBubbled !== undefined) {
        stated.bubble = { ...stated.bubble, target: ev.targetBubbled };
      }
      break;
    case 'signature.create':
    case 'signature.update':
      return signatureValues(ev);
    case 'note.created':
    case 'note.updated':
      stated.title = ev.title;
      if (ev.content !== undefined) stated.body = ev.content;
      if (ev.severity !== undefined) stated.severity = ev.severity;
      if (ev.locked !== undefined) stated.locked = ev.locked;
      break;
    case 'map.create':
      stated.name = ev.name;
      break;
    case 'map.update': {
      if (ev.name !== undefined) stated.name = ev.name;
      const { deleteExpiredConnections, deleteEolConnections, autoEolConnections } = ev;
      const settings: AuditPrev['settings'] = {};
      if (deleteExpiredConnections !== undefined) {
        settings.deleteExpiredConnections = deleteExpiredConnections;
      }
      if (deleteEolConnections !== undefined) settings.deleteEolConnections = deleteEolConnections;
      if (autoEolConnections !== undefined) settings.autoEolConnections = autoEolConnections;
      // Migration 0069 switched this off on every map without an event, so a stored
      // `true` does not say what a later edit replaced.
      if (ev.trackAbyssalJumps !== undefined) {
        settings.trackAbyssalJumps = ev.trackAbyssalJumps ? undefined : false;
      }
      if (Object.keys(settings).length > 0) stated.settings = settings;
      break;
    }
    default:
      break;
  }
  return stated;
}

type SignatureFields = Omit<
  Partial<Extract<MapEventPayload, { kind: 'signature.create' }>>,
  'kind' | 'eventId'
>;

function signatureValues(ev: SignatureFields): AuditPrev {
  const stated: AuditPrev = {};
  if (ev.groupKey !== undefined) stated.group = ev.groupKey;
  if (ev.name !== undefined) stated.name = ev.name;
  if (ev.eolStage !== undefined) stated.eol = ev.eolStage;
  if (ev.description !== undefined) stated.notes = ev.description;
  if (ev.expiresAt !== undefined) stated.lifetime = ev.expiresAt;
  // A type with no wormhole code, or a link whose far end did not resolve, is
  // something the payload does not name, not an empty value.
  if (ev.typeId !== undefined || ev.wormholeCode !== undefined) {
    stated.type = ev.wormholeCode ?? (ev.typeId === null ? null : undefined);
  }
  if (ev.mapConnectionId !== undefined) {
    stated.leads_to =
      ev.mapConnectionId === null ? null : (ev.leadsToMapSystemId ?? undefined);
  }
  return stated;
}
