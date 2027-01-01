import 'server-only';
import { and, asc, eq, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '@/db/client';
import { apCharacter, apMapEvent, apMapSystem, apUser, universeSystem } from '@/db/schema';
import {
  auditConditions,
  auditTextError,
  contains,
  isOneOf,
  isRestoringDelete,
  KIND_CLASS,
  type AuditSelection,
} from '@/lib/map/auditFeed';
import { auditRangeBounds, parseAuditView } from '@/lib/map/auditQuery';
import { mapSystemNames } from '@/lib/map/mutations/core';
import type { MapEventKind } from '@/lib/realtime/protocol';
import type {
  AuditAction,
  AuditFilterKey,
  AuditQuery,
  AuditQueryError,
  AuditSource,
  AuditSubjectType,
  AuditSuggestion,
  AuditSuggestKey,
  AuditSummary,
} from '@/types';

const MAX_BUCKETS = 60;
const NO_QUERY: AuditQuery = { filters: [], text: [] };

/** The filter keys decided by an event's kind and source, with the value an event has. */
type KindValues = { type?: AuditSubjectType; action?: AuditAction; source: AuditSource };
const KIND_KEYS = ['type', 'action', 'source'] as const satisfies (keyof KindValues)[];

const withoutKeys = (query: AuditQuery, keys: readonly AuditFilterKey[]): AuditQuery => ({
  ...query,
  filters: query.filters.filter((filter) => !keys.includes(filter.key)),
});

/** Whether an event passes the type, action and source filters, `leftOut` ignored. */
function passes(
  query: AuditQuery,
  values: KindValues,
  leftOut?: (typeof KIND_KEYS)[number],
): boolean {
  return KIND_KEYS.every((key) => {
    if (key === leftOut) return true;
    const filters = query.filters.filter((filter) => filter.key === key);
    const included = filters.filter((filter) => !filter.exclude);
    return (
      (included.length === 0 || included.some((filter) => filter.value === values[key])) &&
      !filters.some((filter) => filter.exclude && filter.value === values[key])
    );
  });
}

/**
 * Count the events of a view: in total, over time and per facet. An open end of the
 * range is the map's first event, and `now`.
 */
export async function summarizeAudit(selection: AuditSelection, now: Date): Promise<AuditSummary> {
  const to = selection.to ?? now;
  const from = selection.from ?? (await firstEventTime(selection.mapId)) ?? to;
  // Both ends are inclusive, so the range is one millisecond longer than their distance.
  const spanMs = Math.max(0, to.getTime() - from.getTime());
  const bucketSeconds = Math.ceil((spanMs + 1) / 1000 / MAX_BUCKETS);
  const bucketMs = bucketSeconds * 1000;

  const summary: AuditSummary = {
    total: 0,
    bucketSeconds,
    buckets: Array.from({ length: Math.floor(spanMs / bucketMs) + 1 }, (_, index) => ({
      start: new Date(from.getTime() + index * bucketMs).toISOString(),
      count: 0,
      removed: 0,
    })),
    facets: {
      type: { system: 0, connection: 0, signature: 0, note: 0, map: 0, access: 0 },
      action: { added: 0, changed: 0, removed: 0 },
      automation: 0,
      pilots: null,
    },
  };

  const bounded = { ...selection, from, to };
  const [groups, pilots] = await Promise.all([
    countByKind(bounded, bucketSeconds),
    selection.hideActors ? null : countPilots(bounded),
  ]);
  summary.facets.pilots = pilots;

  const { query } = selection;
  for (const { bucket, kind, isRestore, isAutomated, count } of groups) {
    const filedAs = KIND_CLASS[kind as MapEventKind] as
      | (typeof KIND_CLASS)[MapEventKind]
      | undefined;
    const values: KindValues = {
      type: filedAs?.type,
      action: isRestore ? 'changed' : filedAs?.action,
      source: isAutomated ? 'automation' : 'pilot',
    };
    if (values.type && passes(query, values, 'type')) summary.facets.type[values.type] += count;
    if (values.action && passes(query, values, 'action')) {
      summary.facets.action[values.action] += count;
    }
    if (isAutomated && passes(query, values, 'source')) summary.facets.automation += count;
    if (passes(query, values)) {
      const entry = summary.buckets[bucket]!;
      summary.total += count;
      entry.count += count;
      if (values.action === 'removed') entry.removed += count;
    }
  }
  return summary;
}

async function firstEventTime(mapId: bigint): Promise<Date | undefined> {
  const everything = await auditConditions({
    mapId,
    query: NO_QUERY,
    from: null,
    to: null,
    hideActors: true,
  });
  const [first] = await db
    .select({ occurredAt: apMapEvent.occurredAt })
    .from(apMapEvent)
    .where(and(...everything))
    .orderBy(asc(apMapEvent.occurredAt))
    .limit(1);
  return first?.occurredAt;
}

/**
 * Event counts by bucket and by everything the type, action and source filters look at.
 * Those filters are not applied, so that one pass over the events serves every facet.
 */
async function countByKind(selection: AuditSelection & { from: Date }, bucketSeconds: number) {
  const where = await auditConditions({
    ...selection,
    query: withoutKeys(selection.query, KIND_KEYS),
  });
  const events = db
    .select({
      bucket:
        sql<number>`floor(extract(epoch from ${apMapEvent.occurredAt} - ${selection.from.toISOString()}::timestamptz) / ${bucketSeconds}::bigint)::int`.as(
          'bucket',
        ),
      kind: apMapEvent.kind,
      isRestore: sql<boolean>`${isRestoringDelete}`.as('is_restore'),
      isAutomated: sql<boolean>`${apMapEvent.characterId} is null`.as('is_automated'),
    })
    .from(apMapEvent)
    .where(and(...where))
    .as('events');
  return db
    .select({
      bucket: events.bucket,
      kind: events.kind,
      isRestore: events.isRestore,
      isAutomated: events.isAutomated,
      count: sql<number>`count(*)::int`,
    })
    .from(events)
    .groupBy(events.bucket, events.kind, events.isRestore, events.isAutomated);
}

/** How many different actors the events show, whatever the `actor` filters say. */
async function countPilots(selection: AuditSelection): Promise<number> {
  const where = await auditConditions({
    ...selection,
    query: withoutKeys(selection.query, ['actor']),
  });
  const acting = db
    .selectDistinct({ id: apMapEvent.characterId })
    .from(apMapEvent)
    .where(and(isNotNull(apMapEvent.characterId), ...where))
    .as('acting');
  const [row] = await db
    .select({
      // A character whose account has no main is shown as itself.
      count: sql<number>`count(distinct coalesce(${apUser.mainCharacterId}, ${apCharacter.id}))::int`,
    })
    .from(acting)
    .innerJoin(apCharacter, eq(apCharacter.id, acting.id))
    .innerJoin(apUser, eq(apUser.id, apCharacter.userId));
  return row?.count ?? 0;
}

const SUGGEST_KEYS: AuditSuggestKey[] = ['actor', 'system', 'sig'];
const MAX_SUGGESTIONS = 10;
/** Above this many systems, checking each event for them costs more than counting them all. */
const MAX_SYSTEMS_CHECKED = 100;

export interface AuditSuggestRequest {
  key: AuditSuggestKey;
  /** What has been typed of the value so far. */
  typed: string;
  from: Date | null;
  to: Date | null;
}

/**
 * Read what to suggest from `key`, `q` and the range. Here `q` is the text typed so
 * far, not a query.
 */
export function readSuggestRequest(
  params: Pick<URLSearchParams, 'get'>,
  now: Date,
): { ok: true; request: AuditSuggestRequest } | { ok: false; errors: AuditQueryError[] } {
  const { view, errors } = parseAuditView(params);
  const key = SUGGEST_KEYS.find((known) => known === params.get('key'));
  if (!key) {
    errors.push({
      token: `key=${params.get('key') ?? ''}`,
      message: `Use one of: ${SUGGEST_KEYS.join(', ')}.`,
    });
  }
  const typed = (params.get('q') ?? '').trim().toLowerCase();
  const textError = auditTextError([typed]);
  if (textError) errors.push(textError);
  if (!key || errors.length > 0) return { ok: false, errors };
  return { ok: true, request: { key, typed, ...auditRangeBounds(view.range, now) } };
}

/**
 * Values for a filter being typed, taken from the map's events in the range: an exact
 * match first, then the most frequent.
 */
export async function suggestAuditValues(
  params: AuditSuggestRequest & Pick<AuditSelection, 'mapId' | 'hideActors'>,
): Promise<AuditSuggestion[]> {
  const { key, typed, ...selection } = params;
  const everything = { ...selection, query: NO_QUERY };
  switch (key) {
    case 'actor':
      return selection.hideActors ? [] : suggestActors(everything, typed);
    case 'system':
      return suggestSystems(everything, typed);
    case 'sig':
      return suggestSignatures(everything, typed);
    default:
      return key satisfies never;
  }
}

function best(
  suggestions: AuditSuggestion[],
  isWhole: (value: string) => boolean,
): AuditSuggestion[] {
  const isExact = ({ value }: AuditSuggestion) => Number(isWhole(value));
  return suggestions
    .filter(({ count }) => count > 0)
    .sort((a, b) => isExact(b) - isExact(a) || b.count - a.count || (a.value < b.value ? -1 : 1))
    .slice(0, MAX_SUGGESTIONS);
}

/** Accounts with a character whose name contains the text, each under its main. */
async function suggestActors(selection: AuditSelection, typed: string): Promise<AuditSuggestion[]> {
  const main = alias(apCharacter, 'audit_suggest_main');
  const named = alias(apCharacter, 'audit_suggest_named');
  const characters = await db
    .select({
      id: apCharacter.id,
      name: apCharacter.name,
      userId: apCharacter.userId,
      mainName: main.name,
    })
    .from(apCharacter)
    .innerJoin(apUser, eq(apUser.id, apCharacter.userId))
    .leftJoin(main, eq(main.id, apUser.mainCharacterId))
    .where(
      or(
        inArray(
          apCharacter.userId,
          db.select({ userId: named.userId }).from(named).where(contains(named.name, typed)),
        ),
        contains(main.name, typed),
      ),
    )
    .orderBy(asc(apCharacter.name));
  if (characters.length === 0) return [];

  const counted = await countEvents(selection, apMapEvent.characterId, [
    isOneOf(
      apMapEvent.characterId,
      characters.map((character) => character.id),
    ),
  ]);

  const matches = (name: string) => name.toLowerCase().includes(typed);
  /** Values of accounts with a character, or a main, of exactly this name. */
  const whole = new Set<string>();
  const suggestions = [...Map.groupBy(characters, (c) => c.userId).values()].map((account) => {
    const { mainName } = account[0]!;
    // Without a main, any of its names selects the account.
    const value = mainName ?? account.find(({ name }) => matches(name))!.name;
    if ([value, ...account.map(({ name }) => name)].some((name) => name.toLowerCase() === typed)) {
      whole.add(value);
    }
    const size = `${account.length} ${account.length === 1 ? 'character' : 'characters'}`;
    return {
      value,
      label: value,
      hint: matches(value)
        ? `${mainName === null ? '' : 'main, '}${size}`
        : `alt “${account.find(({ name }) => matches(name))!.name}” matches`,
      count: account.reduce((sum, { id }) => sum + (counted.get(id.toString()) ?? 0), 0),
    };
  });
  return best(suggestions, (value) => whole.has(value));
}

/** The map's systems, past and present, whose name contains the text. */
async function suggestSystems(
  selection: AuditSelection,
  typed: string,
): Promise<AuditSuggestion[]> {
  const systems = await db
    .select({ id: apMapSystem.id, name: universeSystem.name, security: universeSystem.security })
    .from(apMapSystem)
    .innerJoin(universeSystem, eq(universeSystem.id, apMapSystem.systemId))
    .where(and(eq(apMapSystem.mapId, selection.mapId), contains(universeSystem.name, typed)));
  if (systems.length === 0) return [];

  const ids = systems.map((system) => system.id.toString());
  const inNamed = sql`${apMapEvent.systemIds} && ${sql.param(ids)}::bigint[]`;
  const counted = await countEvents(
    selection,
    sql`unnest(${apMapEvent.systemIds})`,
    ids.length <= MAX_SYSTEMS_CHECKED ? [inNamed] : [],
  );
  return best(
    systems.map(({ id, name, security }) => ({
      value: name,
      label: name,
      hint: security,
      count: counted.get(id.toString()) ?? 0,
    })),
    (value) => value.toLowerCase() === typed,
  );
}

/** Events of a selection by the value of `of`, as text. A set-returning `of` counts each value. */
async function countEvents(
  selection: AuditSelection,
  of: SQL | typeof apMapEvent.characterId,
  conditions: SQL[],
): Promise<Map<string, number>> {
  const where = await auditConditions(selection);
  const events = db
    .select({ value: sql<string>`${of}`.as('value') })
    .from(apMapEvent)
    .where(and(...where, ...conditions))
    .as('events');
  const rows = await db
    .select({ value: sql<string>`${events.value}::text`, count: sql<number>`count(*)::int` })
    .from(events)
    .groupBy(events.value);
  return new Map(rows.map((row) => [row.value, row.count]));
}

/** Signature IDs containing the text, each counted wherever it is part of an ID, as `sig:` finds it. */
async function suggestSignatures(
  selection: AuditSelection,
  typed: string,
): Promise<AuditSuggestion[]> {
  const where = await auditConditions({
    ...selection,
    query: {
      text: [],
      filters: [
        typed
          ? { key: 'sig', value: typed, exclude: false }
          : { key: 'type', value: 'signature', exclude: false },
      ],
    },
  });
  const events = db
    .select({
      sigId: sql<string>`${apMapEvent.payload} ->> 'sigId'`.as('sig_id'),
      // A signature event lists the system it is in first.
      mapSystemId: sql<string | null>`${apMapEvent.systemIds}[1]::text`.as('map_system_id'),
    })
    .from(apMapEvent)
    .where(
      and(
        ...where,
        // As the `sig` filter asks: an event no schema reads has an ID the log does not show.
        sql`strpos(${apMapEvent.searchText}, lower(${apMapEvent.payload} ->> 'sigId')) > 0`,
      ),
    )
    .as('events');
  // `sig:` ignores case, so spellings that differ only in case are one value.
  const id = sql<string>`lower(${events.sigId})`;
  const used = await db
    .select({
      id,
      value: sql<string>`min(${events.sigId} collate "C")`,
      count: sql<number>`count(*)::int`,
    })
    .from(events)
    .groupBy(id);
  const found = countWithin(used);
  const offered = best(
    used.map(({ id, value }) => ({ value, label: value, hint: null, count: found.get(id)! })),
    (value) => value.toLowerCase() === typed,
  );
  if (offered.length === 0) return [];

  const places = await db
    .selectDistinct({ id, mapSystemId: events.mapSystemId })
    .from(events)
    .where(
      and(
        isNotNull(events.mapSystemId),
        inArray(
          id,
          offered.map(({ value }) => value.toLowerCase()),
        ),
      ),
    );
  const names = await mapSystemNames(db, new Set(places.map((place) => place.mapSystemId!)));
  return offered.map((suggestion) => {
    const [first, ...others] = places.filter(({ id }) => id === suggestion.value.toLowerCase());
    const name = first && names.get(first.mapSystemId!);
    const inOne = name === undefined ? null : `in ${name}`;
    return { ...suggestion, hint: others.length > 0 ? `in ${others.length + 1} systems` : inOne };
  });
}

/**
 * For each ID, the events of every ID that contains it, its own included. Looks up the
 * parts of each ID, as comparing every ID with every other is too slow for a large map.
 */
function countWithin(used: { id: string; count: number }[]): Map<string, number> {
  const found = new Map(used.map(({ id }) => [id, 0]));
  const lengths = [...new Set(used.map(({ id }) => id.length))];
  for (const { id, count } of used) {
    const parts = new Set<string>();
    for (const length of lengths) {
      for (let start = 0; start + length <= id.length; start++) {
        parts.add(id.slice(start, start + length));
      }
    }
    for (const part of parts) {
      const sum = found.get(part);
      if (sum !== undefined) found.set(part, sum + count);
    }
  }
  return found;
}
