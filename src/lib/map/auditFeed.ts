import 'server-only';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  lte,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapApiToken,
  apMapEvent,
  apMapSystem,
  apUser,
  universeSystem,
} from '@/db/schema';
import { auditSystemIds, describeAuditEvent } from '@/lib/map/auditDescribe';
import {
  auditCursor,
  auditRangeBounds,
  parseAuditQuery,
  parseAuditView,
} from '@/lib/map/auditQuery';
import { readMapSystems, type Tx } from '@/lib/map/mutations/core';
import { isPositionOnlyEvent, parseStoredMapEvent } from '@/lib/map/storedMapEvent';
import type { MapEventKind } from '@/lib/realtime/protocol';
import type {
  AuditAction,
  AuditDescriptor,
  AuditExtras,
  AuditFilter,
  AuditLogEvent,
  AuditLogPage,
  AuditLogRow,
  AuditPrev,
  AuditQuery,
  AuditQueryError,
  AuditSubjectType,
  AuditView,
} from '@/types';

/** Which events of one map to read. */
export interface AuditSelection {
  mapId: bigint;
  query: AuditQuery;
  /** Both ends are inclusive; null is open. */
  from: Date | null;
  to: Date | null;
  /**
   * Blackout restricts the viewer: nothing read may name a pilot, be found by one, or
   * tell of a jump.
   */
  hideActors: boolean;
}

export type AuditRequest = Pick<AuditSelection, 'query' | 'from' | 'to'> & Pick<AuditView, 'sort'>;

/**
 * Each distinct term is matched against every event in the range or looked up by name,
 * so these two limits bound what one request can cost.
 */
const MAX_TERMS = 20;
const MAX_TERMS_LENGTH = 1000;

/** Why these texts, together one request, cannot be searched for, or null when they can. */
export function auditTextError(texts: string[]): AuditQueryError | null {
  if (texts.some((text) => text.includes('\0'))) {
    // Postgres text cannot hold it, so it could only fail.
    return { token: 'q', message: 'The query contains a character that cannot be searched.' };
  }
  if (texts.reduce((sum, text) => sum + text.length, 0) > MAX_TERMS_LENGTH) {
    return { token: 'q', message: `Use at most ${MAX_TERMS_LENGTH} characters.` };
  }
  return null;
}

/** The query without repeats, which cost as much as new terms and change nothing. */
function distinctTerms({ filters, text }: AuditQuery): AuditQuery {
  const distinct = <T>(items: T[], identity: (item: T) => string): T[] => [
    ...new Map(items.map((item) => [identity(item), item])).values(),
  ];
  return {
    filters: distinct(filters, (f) => `${f.exclude}:${f.key}:${f.value.toLowerCase()}`),
    text: distinct(text, (word) => word.toLowerCase()),
  };
}

/**
 * Read the view a request asks for, with presets counted back from `now`. Any part
 * that cannot be read is an error, and then there is no view to run.
 */
export function readAuditRequest(
  params: Pick<URLSearchParams, 'get'>,
  now: Date,
): { ok: true; request: AuditRequest } | { ok: false; errors: AuditQueryError[] } {
  const { view, errors: viewErrors } = parseAuditView(params);
  const { query: written, errors: queryErrors } = parseAuditQuery(view.q);
  const errors = [...viewErrors, ...queryErrors];
  const query = distinctTerms(written);
  const terms = [...query.filters.map((filter) => filter.value), ...query.text];
  const textError = auditTextError(terms);
  if (textError) errors.push(textError);
  if (terms.length > MAX_TERMS) {
    errors.push({ token: 'q', message: `Use at most ${MAX_TERMS} different filters and words.` });
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, request: { query, ...auditRangeBounds(view.range, now), sort: view.sort } };
}

/**
 * What each kind files under. `describeAuditEvent` says the same of every event it can
 * read; this is for filtering in SQL and for the events it cannot.
 */
export const KIND_CLASS: Record<MapEventKind, { type: AuditSubjectType; action: AuditAction }> = {
  'system.added': { type: 'system', action: 'added' },
  'system.removed': { type: 'system', action: 'removed' },
  'system.updated': { type: 'system', action: 'changed' },
  'connection.create': { type: 'connection', action: 'added' },
  'connection.update': { type: 'connection', action: 'changed' },
  'connection.delete': { type: 'connection', action: 'removed' },
  'signature.create': { type: 'signature', action: 'added' },
  'signature.update': { type: 'signature', action: 'changed' },
  'signature.delete': { type: 'signature', action: 'removed' },
  'note.created': { type: 'note', action: 'added' },
  'note.updated': { type: 'note', action: 'changed' },
  'note.deleted': { type: 'note', action: 'removed' },
  'map.create': { type: 'map', action: 'added' },
  'map.update': { type: 'map', action: 'changed' },
  // Without a `deletedAt` it is a restore, see `isRestoringDelete`.
  'map.delete': { type: 'map', action: 'removed' },
  'map.restore': { type: 'map', action: 'changed' },
  'map.purge': { type: 'map', action: 'removed' },
  'access.granted': { type: 'access', action: 'added' },
  'access.revoked': { type: 'access', action: 'removed' },
  'share.created': { type: 'access', action: 'added' },
  'share.revoked': { type: 'access', action: 'removed' },
  'api.enabled': { type: 'access', action: 'added' },
  'api.disabled': { type: 'access', action: 'removed' },
  'api.scopes_changed': { type: 'access', action: 'changed' },
  'api.token_created': { type: 'access', action: 'added' },
  'api.token_revoked': { type: 'access', action: 'removed' },
  'api.token_suspended': { type: 'access', action: 'changed' },
};
const KINDS = Object.keys(KIND_CLASS) as MapEventKind[];

export const isRestoringDelete = sql`(${apMapEvent.kind} = 'map.delete' and ${apMapEvent.payload} ->> 'deletedAt' is null)`;

function actionCondition(action: AuditAction): SQL {
  const ofKind = inArray(
    apMapEvent.kind,
    KINDS.filter((kind) => KIND_CLASS[kind].action === action),
  );
  if (action === 'changed') return or(ofKind, isRestoringDelete)!;
  if (action === 'removed') return sql`(${ofKind} and not ${isRestoringDelete})`;
  return ofKind;
}

export const isOneOf = (column: SQLWrapper, ids: bigint[]): SQL =>
  sql`${column} = any(${sql.param(ids.map(String))}::bigint[])`;

export const contains = (column: SQLWrapper, lowerCased: string): SQL =>
  sql`strpos(lower(${column}), ${lowerCased}) > 0`;

/** `LIKE` rather than `strpos`, because only `LIKE` can use the trigram index. */
const searchTextContains = (lowerCased: string): SQL =>
  sql`${apMapEvent.searchText} like ${`%${lowerCased.replace(/[\\%_]/g, '\\$&')}%`}`;

// Every event is attributed to the main of the acting character's account as of now,
// so a character that moves to another account takes its history along.
const mainCharacter = alias(apCharacter, 'audit_log_main');

/** A name typed in full means that one; otherwise every name containing it. */
function wholeElsePartial<T extends { name: string }>(rows: T[], lowerCased: string): T[] {
  const whole = rows.filter((row) => row.name.toLowerCase() === lowerCased);
  return whole.length > 0 ? whole : rows;
}

/**
 * Every character of the accounts this name selects. A whole name counts only if its
 * account is in the map's log, so that a pilot who never acted there hides no one.
 */
async function accountCharacterIds(mapId: bigint, lowerCased: string): Promise<bigint[]> {
  const named = await db
    .select({ id: apCharacter.id, userId: apCharacter.userId, name: apCharacter.name })
    .from(apCharacter)
    .where(contains(apCharacter.name, lowerCased));
  const preferred = wholeElsePartial(named, lowerCased);
  const ids = await sameAccountIds(preferred);
  if (preferred.length === named.length || (await haveActed(mapId, ids))) return ids;
  return sameAccountIds(named);
}

/** Whether the log of the map shows an event by any of these characters, at any time. */
async function haveActed(mapId: bigint, characterIds: bigint[]): Promise<boolean> {
  const found = await db
    .select({ id: apMapEvent.id })
    .from(apMapEvent)
    .where(
      and(
        eq(apMapEvent.mapId, mapId),
        isOneOf(apMapEvent.characterId, characterIds),
        sql`not ${isPositionOnlyEvent}`,
      ),
    )
    .limit(1);
  return found.length > 0;
}

/** Every character of the accounts that have, or are shown under, one of these. */
async function sameAccountIds(named: { id: bigint; userId: number }[]): Promise<bigint[]> {
  if (named.length === 0) return [];
  const rows = await db
    .select({ id: apCharacter.id })
    .from(apCharacter)
    .innerJoin(apUser, eq(apUser.id, apCharacter.userId))
    .where(
      or(
        inArray(apUser.id, [...new Set(named.map((row) => row.userId))]),
        // A main can have moved to another account and still be the one shown.
        inArray(
          apUser.mainCharacterId,
          named.map((row) => row.id),
        ),
      ),
    );
  return rows.map((row) => row.id);
}

/** Every character whose actor cell, its main's name or its own, contains the text. */
async function charactersShowing(lowerCased: string): Promise<bigint[]> {
  const rows = await db
    .select({ id: apCharacter.id })
    .from(apCharacter)
    .innerJoin(apUser, eq(apUser.id, apCharacter.userId))
    .leftJoin(mainCharacter, eq(mainCharacter.id, apUser.mainCharacterId))
    .where(or(contains(apCharacter.name, lowerCased), contains(mainCharacter.name, lowerCased)));
  return rows.map((row) => row.id);
}

/** `ap_map_system` ids of the map's systems of this name, past and present. */
async function namedMapSystems(mapId: bigint, lowerCased: string): Promise<bigint[]> {
  const rows = await db
    .select({ id: apMapSystem.id, name: universeSystem.name })
    .from(apMapSystem)
    .innerJoin(universeSystem, eq(universeSystem.id, apMapSystem.systemId))
    .where(and(eq(apMapSystem.mapId, mapId), contains(universeSystem.name, lowerCased)));
  return wholeElsePartial(rows, lowerCased).map((row) => row.id);
}

/** Above this many systems, comparing them with each event costs more than the index saves. */
const MAX_INDEXED_SYSTEMS = 100;

/**
 * Whether an event touches one of the systems these names select. `&&` can use the
 * index but compares every pair of ids, while `= any` of a long list is one hash lookup.
 * So a long list, or an exclusion, which no index serves, is looked up once for each of
 * the event's systems. `&&` then sees only the rare event that has more than three.
 */
async function systemCondition(mapId: bigint, names: string[], exclude: boolean): Promise<SQL> {
  const named = await Promise.all(names.map((name) => namedMapSystems(mapId, name.toLowerCase())));
  // One list for all the names, so that more names do not cost more per event.
  const ids = [...new Set(named.flat())];
  const { systemIds } = apMapEvent;
  const overlaps = sql`${systemIds} && ${sql.param(ids.map(String))}::bigint[]`;
  if (!exclude && ids.length <= MAX_INDEXED_SYSTEMS) return overlaps;
  return or(
    isOneOf(sql`${systemIds}[1]`, ids),
    isOneOf(sql`${systemIds}[2]`, ids),
    isOneOf(sql`${systemIds}[3]`, ids),
    sql`(cardinality(${systemIds}) > 3 and ${overlaps})`,
  )!;
}

/** No pilot made the event, as opposed to one whose character is gone. Never null. */
export const isAutomatedEvent = sql<boolean>`(${apMapEvent.characterId} is null and not ${apMapEvent.actorErased})`;

/** The SQL meaning of one filter, ignoring `exclude`. It can be null. */
async function filterCondition(mapId: bigint, filter: AuditFilter): Promise<SQL> {
  switch (filter.key) {
    case 'actor':
      return isOneOf(
        apMapEvent.characterId,
        await accountCharacterIds(mapId, filter.value.toLowerCase()),
      );
    case 'system':
      return systemCondition(mapId, [filter.value], filter.exclude);
    case 'sig': {
      const sigId = filter.value.toLowerCase();
      const matches = and(
        inArray(
          apMapEvent.kind,
          KINDS.filter((kind) => KIND_CLASS[kind].type === 'signature'),
        ),
        contains(sql`${apMapEvent.payload} ->> 'sigId'`, sigId),
      )!;
      // The search text holds the ID too, and it is indexed.
      return filter.exclude ? matches : and(searchTextContains(sigId), matches)!;
    }
    case 'type':
      return inArray(
        apMapEvent.kind,
        KINDS.filter((kind) => KIND_CLASS[kind].type === filter.value),
      );
    case 'action':
      return actionCondition(filter.value);
    case 'field':
      return sql`${apMapEvent.changed} && array[${filter.value}]::text[]`;
    case 'source':
      return filter.value === 'automation' ? isAutomatedEvent : sql`not ${isAutomatedEvent}`;
    default:
      return filter satisfies never;
  }
}

/**
 * The SQL meaning of filters that share a key and `exclude`: any of them matches,
 * ignoring `exclude`. It can be null.
 */
async function anyFilterCondition(mapId: bigint, filters: AuditFilter[]): Promise<SQL> {
  const [{ key, exclude }] = filters as [AuditFilter];
  if (key === 'system') {
    const names = filters.map((filter) => filter.value);
    return systemCondition(mapId, names, exclude);
  }
  return or(...(await Promise.all(filters.map((filter) => filterCondition(mapId, filter)))))!;
}

/**
 * The conditions on `ap_map_event` that select exactly the events the log shows for a
 * selection. Names in the query are resolved here, so every condition is on the event
 * table alone and can use its indexes.
 */
export async function auditConditions(selection: AuditSelection): Promise<SQL[]> {
  const { mapId, query, from, to, hideActors } = selection;
  const filters = query.filters.filter((f) => !(hideActors && f.key === 'actor'));

  const groups = Map.groupBy(filters, ({ exclude, key }) => `${exclude}:${key}`);

  const [filtered, words] = await Promise.all([
    Promise.all(
      [...groups.values()].map(async (group) => {
        const condition = await anyFilterCondition(mapId, group);
        // A null condition is not a match, so it must not hide the row.
        return group[0]!.exclude ? sql`(${condition}) is not true` : condition;
      }),
    ),
    Promise.all(
      query.text.map(async (text) => {
        const word = text.toLowerCase();
        const pilots = hideActors ? [] : await charactersShowing(word);
        // Left out when empty: an OR would keep the trigram index from being enough.
        return pilots.length > 0
          ? or(searchTextContains(word), isOneOf(apMapEvent.characterId, pilots))!
          : searchTextContains(word);
      }),
    ),
  ]);

  return [
    eq(apMapEvent.mapId, mapId),
    sql`not ${isPositionOnlyEvent}`,
    // Events are stored to the millisecond, as the view's instants are.
    ...(from ? [gte(apMapEvent.occurredAt, from)] : []),
    ...(to ? [lte(apMapEvent.occurredAt, to)] : []),
    ...filtered,
    ...words,
  ];
}

type Position = { occurredAt: string; id: string };

/** The first condition repeats part of the second so partitions can be pruned. */
function newerThan({ occurredAt, id }: Position): SQL {
  return sql`(${apMapEvent.occurredAt} >= ${occurredAt}::timestamptz and (${apMapEvent.occurredAt}, ${apMapEvent.id}) > (${occurredAt}::timestamptz, ${id}::bigint))`;
}
function olderThan({ occurredAt, id }: Position): SQL {
  return sql`(${apMapEvent.occurredAt} <= ${occurredAt}::timestamptz and (${apMapEvent.occurredAt}, ${apMapEvent.id}) < (${occurredAt}::timestamptz, ${id}::bigint))`;
}

export interface AuditFeedParams extends AuditSelection {
  sort: AuditView['sort'];
  limit: number;
  /** Continue after this event, in the direction of `sort`. */
  cursor?: Position | null;
  /** Only events newer than this one, whatever the sort. */
  after?: Position | null;
}

/** One keyset page of the log. */
export async function queryAuditLog(params: AuditFeedParams): Promise<AuditLogPage> {
  const { sort, limit, cursor, after, hideActors } = params;
  const where = await auditConditions(params);
  if (cursor) where.push(sort === 'asc' ? newerThan(cursor) : olderThan(cursor));
  if (after) where.push(newerThan(after));

  const direction = sort === 'asc' ? asc : desc;
  const fetched = await selectAuditEvents()
    .where(and(...where))
    .orderBy(direction(apMapEvent.occurredAt), direction(apMapEvent.id))
    .limit(limit + 1);

  const page = fetched.slice(0, limit);
  const last = page.at(-1);
  return {
    rows: await toAuditRows(page, hideActors),
    nextCursor:
      fetched.length > limit && last
        ? auditCursor({ occurredAt: last.occurredAt.toISOString(), id: last.id.toString() })
        : null,
  };
}

/** One event of the map in full, or null when the log has no such event. */
export async function readAuditEvent(params: {
  mapId: bigint;
  eventId: bigint;
  hideActors: boolean;
}): Promise<AuditLogEvent | null> {
  const { mapId, eventId, hideActors } = params;
  const [event] = await selectAuditEvents()
    .where(
      and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.id, eventId), sql`not ${isPositionOnlyEvent}`),
    )
    .limit(1);
  if (!event) return null;
  const [row] = await toAuditRows([event], hideActors);
  if (!row) return null;

  const [stored] = await db
    .select({ audit: apMapEvent.audit })
    .from(apMapEvent)
    .where(and(eq(apMapEvent.id, eventId), eq(apMapEvent.occurredAt, event.occurredAt)));
  const audit = (stored?.audit ?? null) as AuditExtras | null;
  if (!hideActors) return { row, payload: event.payload, audit };
  return {
    row,
    payload: redactPayload(event.payload),
    audit: audit?.prev || audit?.tags ? { prev: audit.prev, tags: audit.tags } : null,
    // Said of every delete, or its absence would tell that no jumps were stored.
    ...(event.kind === 'connection.delete' && { jumpsHidden: true }),
  };
}

// `lastAliveAt` of a `connection.delete` is often the time of the last jump. It goes whatever
// it holds, or its presence would tell that no jump came later.
const HIDDEN_KEY = /(?:ByName|CharacterName|CharacterId)$|^lastAliveAt$/;

/** The payload without the keys that name a character or tell of a jump, at any depth. */
function redactPayload(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactPayload);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !HIDDEN_KEY.test(key))
      .map(([key, inner]) => [key, redactPayload(inner)]),
  );
}

export type StoredAuditEvent = Awaited<ReturnType<typeof selectAuditEvents>>[number];

/** Stored events with what `toAuditRows` needs of each. The caller adds the conditions. */
export function selectAuditEvents(exec: Pick<Tx, 'select'> = db) {
  return exec
    .select({
      id: apMapEvent.id,
      occurredAt: apMapEvent.occurredAt,
      kind: apMapEvent.kind,
      payload: apMapEvent.payload,
      // Not the whole column: it can hold hundreds of jumps.
      prev: sql<AuditPrev | null>`${apMapEvent.audit} -> 'prev'`,
      tags: sql<AuditExtras['tags'] | null>`${apMapEvent.audit} -> 'tags'`,
      tagScheme: apMap.tagScheme,
      characterId: apMapEvent.characterId,
      isAutomated: isAutomatedEvent,
      characterName: apCharacter.name,
      mainId: mainCharacter.id,
      mainName: mainCharacter.name,
    })
    .from(apMapEvent)
    .leftJoin(apMap, eq(apMap.id, apMapEvent.mapId))
    .leftJoin(apCharacter, eq(apCharacter.id, apMapEvent.characterId))
    .leftJoin(apUser, eq(apUser.id, apCharacter.userId))
    .leftJoin(mainCharacter, eq(mainCharacter.id, apUser.mainCharacterId))
    .$dynamic();
}

/** The rows the log shows for these events, in their order, a canvas drag left out. */
export async function toAuditRows(
  events: StoredAuditEvent[],
  hideActors: boolean,
): Promise<AuditLogRow[]> {
  const parsed = events.map((event) => ({
    event,
    payload: parseStoredMapEvent(event.payload, event.prev),
  }));
  const [systems, tokenOwners] = await Promise.all([
    readMapSystems(
      db,
      new Set(
        parsed.flatMap(({ event, payload }) =>
          payload ? auditSystemIds(payload, event.prev) : [],
        ),
      ),
    ),
    readTokenOwners(
      hideActors
        ? []
        : parsed.flatMap(({ payload }) =>
            payload?.kind === 'api.token_revoked' || payload?.kind === 'api.token_suspended'
              ? [payload.tokenId]
              : [],
          ),
    ),
  ]);

  return parsed.flatMap(({ event, payload }) => {
    const { occurredAt, prev, tags, tagScheme } = event;
    const tokenOwner =
      !hideActors && payload && 'tokenId' in payload
        ? (tokenOwners.get(payload.tokenId) ?? null)
        : undefined;
    const descriptor = payload
      ? describeAuditEvent({
          payload,
          occurredAt,
          prev,
          tags,
          names: { systems, tagScheme, tokenOwner },
        })
      : describeUnreadable(event);
    if (!descriptor) return [];
    return [
      {
        ...descriptor,
        id: event.id.toString(),
        occurredAt: occurredAt.toISOString(),
        kind: event.kind,
        source: event.isAutomated ? ('automation' as const) : ('pilot' as const),
        ...(hideActors ? {} : { actor: actorOf(event) }),
      },
    ];
  });
}

function actorOf(event: StoredAuditEvent): AuditLogRow['actor'] {
  if (event.characterId === null) return null;
  const actingId = event.characterId.toString();
  const actingName = event.characterName ?? 'Unknown pilot';
  return {
    mainId: event.mainId?.toString() ?? actingId,
    mainName: event.mainName ?? actingName,
    actingId,
    actingName,
  };
}

/** An event no known schema reads, shown by its kind, which is also its search text. */
function describeUnreadable({ kind, payload }: StoredAuditEvent): AuditDescriptor {
  const known = KIND_CLASS[kind as MapEventKind] as (typeof KIND_CLASS)[MapEventKind] | undefined;
  const isRestore =
    kind === 'map.delete' && !(payload as { deletedAt?: unknown } | null)?.deletedAt;
  return {
    subjectType: known?.type ?? 'map',
    subjectId: null,
    action: isRestore ? 'changed' : (known?.action ?? 'changed'),
    verb: kind,
    noun: '',
    targets: [],
    changes: [],
    note: null,
    systemIds: [],
  };
}

/** Name of the main of the account owning each token; missing when the account is gone. */
async function readTokenOwners(tokenIds: string[]): Promise<Map<string, string | null>> {
  if (tokenIds.length === 0) return new Map();
  const rows = await db
    .select({ tokenId: apMapApiToken.id, name: apCharacter.name })
    .from(apMapApiToken)
    .innerJoin(apUser, eq(apUser.id, apMapApiToken.userId))
    .leftJoin(
      apCharacter,
      and(eq(apCharacter.id, apUser.mainCharacterId), eq(apCharacter.userId, apUser.id)),
    )
    .where(inArray(apMapApiToken.id, [...new Set(tokenIds)].map(BigInt)));
  return new Map(rows.map((row) => [row.tokenId.toString(), row.name]));
}
