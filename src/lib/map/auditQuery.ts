import { z } from 'zod';
import { AUDIT_FIELD_LABELS } from '@/lib/map/auditDescribe';
import type {
  AuditAction,
  AuditFieldKey,
  AuditFilter,
  AuditFilterKey,
  AuditLogRow,
  AuditQuery,
  AuditQueryError,
  AuditRange,
  AuditRangePreset,
  AuditSource,
  AuditSpan,
  AuditSubjectType,
  AuditSuggestKey,
  AuditView,
} from '@/types';

// No `import 'server-only'` and no DB client: the audit page parses the same query
// string in the browser that the API routes parse on the server.

/** The query a URL without a `q` parameter stands for. */
export const AUDIT_DEFAULT_QUERY = '-source:automation';
export const AUDIT_DEFAULT_PRESET: AuditRangePreset = '24h';

/** The most events one export holds. */
export const AUDIT_EXPORT_LIMIT = 10_000;

const MAX_EVENT_ID = 9223372036854775807n;
/** ISO writes later years with a sign and six digits, which Postgres refuses. */
const MAX_INSTANT = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Length of each preset; null is unbounded. */
const PRESET_MS: Record<AuditRangePreset, number | null> = {
  '15m': 15 * MINUTE,
  '1h': HOUR,
  '3h': 3 * HOUR,
  '6h': 6 * HOUR,
  '24h': DAY,
  '3d': 3 * DAY,
  '7d': 7 * DAY,
  '30d': 30 * DAY,
  all: null,
};
export const AUDIT_RANGE_PRESETS = Object.keys(PRESET_MS) as AuditRangePreset[];

// Records rather than arrays, so a member missing from the union fails to compile.
const keysOf = <K extends string>(record: Record<K, true>) => Object.keys(record) as K[];
const FILTER_KEYS = keysOf<AuditFilterKey>({
  actor: true,
  system: true,
  sig: true,
  type: true,
  action: true,
  field: true,
  source: true,
});
/** The filter keys whose values the log can suggest. */
export const AUDIT_SUGGEST_KEYS = keysOf<AuditSuggestKey>({ actor: true, system: true, sig: true });
const SUBJECT_TYPES = keysOf<AuditSubjectType>({
  system: true,
  connection: true,
  signature: true,
  note: true,
  map: true,
  access: true,
});
const ACTIONS = keysOf<AuditAction>({ added: true, changed: true, removed: true });
const SOURCES = keysOf<AuditSource>({ pilot: true, automation: true });
const FIELD_KEYS = Object.keys(AUDIT_FIELD_LABELS) as AuditFieldKey[];

const KEY_PREFIX = '(-?)([a-z]\\w*):';
/** A word that would read as `key:value` if it were not quoted. */
const LOOKS_LIKE_FILTER = new RegExp(`^${KEY_PREFIX}`, 'i');
/**
 * One token: an optional `key:` prefix, then a quoted or a plain value. Inside
 * quotes `\"` and `\\` are escapes and any other backslash is literal.
 * Groups: 1 `-`, 2 key, 3 quoted text, 4 closing quote, 5 plain text.
 */
const TOKEN = new RegExp(
  `(?:${KEY_PREFIX})?(?:"((?:[^"\\\\]|\\\\["\\\\]|\\\\(?!["\\\\]))*)("?)|(\\S*))`,
  'iy',
);

/**
 * Parse a query string. `query` holds every part that parsed; each part that did
 * not is in `errors` and nowhere else, so a caller must not run a query that came
 * back with errors.
 */
export function parseAuditQuery(q: string): { query: AuditQuery; errors: AuditQueryError[] } {
  const query: AuditQuery = { filters: [], text: [] };
  const errors: AuditQueryError[] = [];

  for (const { token, key, value, exclude, isUnclosed } of tokensOf(q)) {
    if (isUnclosed) {
      errors.push({ token, message: 'Missing closing quote.' });
    } else if (key === undefined) {
      if (value) query.text.push(value);
    } else {
      const result = toFilter(key, value, exclude);
      if (typeof result === 'string') errors.push({ token, message: result });
      else query.filters.push(result);
    }
  }
  return { query, errors };
}

/**
 * The filter at the very end of a query string that is still being typed, if the log
 * can suggest values for it. `start` is where it begins, its `-` included.
 */
export function auditFilterBeingTyped(
  q: string,
): { key: AuditSuggestKey; typed: string; exclude: boolean; start: number } | null {
  const last = [...tokensOf(q)].at(-1);
  // A space after a token ends it.
  if (!last || last.start + last.token.length < q.length) return null;
  const key = AUDIT_SUGGEST_KEYS.find((known) => known === last.key);
  return key ? { key, typed: last.value, exclude: last.exclude, start: last.start } : null;
}

/** The canonical query string of a parsed query: filters first, then free text. */
export function serializeAuditQuery({ filters, text }: AuditQuery): string {
  return [
    ...filters.map(
      (f) => `${f.exclude ? '-' : ''}${f.key}:${quoteIf(needsQuotes(f.value), f.value)}`,
    ),
    ...text.map((t) => quoteIf(needsQuotes(t) || LOOKS_LIKE_FILTER.test(t), t)),
  ].join(' ');
}

/**
 * The query with a filter added. It replaces its own opposite, since a value both
 * asked for and excluded matches nothing. A filter already there changes nothing.
 */
export function withAuditFilter(query: AuditQuery, filter: AuditFilter): AuditQuery {
  const sameValue = query.filters.filter(
    (f) => f.key === filter.key && f.value.toLowerCase() === filter.value.toLowerCase(),
  );
  if (sameValue.some((f) => f.exclude === filter.exclude)) return query;
  return {
    ...query,
    filters: [...query.filters.filter((f) => !sameValue.includes(f)), filter],
  };
}

/** The query without the filter if it has it, else with it added. */
export function toggleAuditFilter(query: AuditQuery, filter: AuditFilter): AuditQuery {
  const added = withAuditFilter(query, filter);
  if (added !== query) return added;
  return { ...query, filters: query.filters.filter((f) => !isSameFilter(f, filter)) };
}

/** Whether two filters select the same events. */
export function isSameFilter(a: AuditFilter, b: AuditFilter): boolean {
  return (
    a.key === b.key && a.exclude === b.exclude && a.value.toLowerCase() === b.value.toLowerCase()
  );
}

/** The query with a free-text phrase added, unless it is already there. */
export function withAuditText(query: AuditQuery, text: string): AuditQuery {
  const phrase = text.trim();
  const known = query.text.some((t) => t.toLowerCase() === phrase.toLowerCase());
  return !phrase || known ? query : { ...query, text: [...query.text, phrase] };
}

/** The filter that selects events by whoever made this one, or null if they are hidden or deleted. */
export function auditActorFilter(
  { source, actor }: Pick<AuditLogRow, 'source' | 'actor'>,
  exclude = false,
): AuditFilter | null {
  if (source === 'automation') return { key: 'source', value: 'automation', exclude };
  return actor ? { key: 'actor', value: actor.mainName, exclude } : null;
}

/** Who made an event, as the log names them. */
export function auditActorName({ source, actor }: Pick<AuditLogRow, 'source' | 'actor'>): string {
  if (source === 'automation') return 'Automation';
  return actor === null ? 'Deleted pilot' : (actor?.mainName ?? 'Hidden');
}

/**
 * Read a view from URL parameters. A parameter that cannot be read is reported in
 * `errors` and leaves its default in `view`. The query string is carried as typed;
 * parse `view.q` for its own errors.
 */
export function parseAuditView(params: Pick<URLSearchParams, 'get'>): {
  view: AuditView;
  errors: AuditQueryError[];
} {
  const errors: AuditQueryError[] = [];

  const read = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
    const raw = params.get(name);
    if (raw === null) return fallback;
    const value = allowed.find((a) => a === raw);
    if (value !== undefined) return value;
    errors.push({ token: `${name}=${raw}`, message: `Use one of: ${allowed.join(', ')}.` });
    return fallback;
  };

  const instant = (name: string): string | null => {
    const raw = params.get(name);
    if (raw === null) {
      errors.push({ token: name, message: 'A custom range needs both "from" and "to".' });
      return null;
    }
    const iso = toAuditInstant(raw);
    if (iso === null) {
      errors.push({
        token: `${name}=${raw}`,
        message: 'Not a valid time. Use the form 2026-12-31T20:06:41Z.',
      });
    }
    return iso;
  };

  let range: AuditRange = { preset: read('range', AUDIT_RANGE_PRESETS, AUDIT_DEFAULT_PRESET) };
  if (params.get('from') !== null || params.get('to') !== null) {
    const from = instant('from');
    const to = instant('to');
    if (from !== null && to !== null) {
      if (from <= to) range = { from, to };
      else errors.push({ token: `from=${from}`, message: 'The range ends before it starts.' });
    }
    const zoomed = params.get('zoomed');
    if (zoomed !== null) {
      const zoomedFrom = readZoomedFrom(zoomed);
      if (!zoomedFrom) errors.push({ token: `zoomed=${zoomed}`, message: 'Not a time range.' });
      else if (!('preset' in range)) range = { ...range, zoomedFrom };
    }
  }

  const sort = read('sort', ['desc', 'asc'], 'desc');
  const tz = read('tz', ['eve', 'local'], 'eve');
  const group = read('group', ['on', 'off'], 'on') === 'on';

  let event = params.get('event');
  if (event !== null && !/^\d+$/.test(event)) {
    errors.push({ token: `event=${event}`, message: 'Not an event id.' });
    event = null;
  }

  const q = params.get('q') ?? AUDIT_DEFAULT_QUERY;
  return { view: { q, range, sort, tz, group, event }, errors };
}

/** The `zoomed` parameter: a preset, or the two instants of a span with `/` between them. */
function readZoomedFrom(raw: string): { preset: AuditRangePreset } | AuditSpan | null {
  const preset = AUDIT_RANGE_PRESETS.find((known) => known === raw);
  if (preset) return { preset };
  const [from, to, ...rest] = raw.split('/').map(toAuditInstant);
  return from && to && rest.length === 0 && from <= to ? { from, to } : null;
}

/** The URL parameters of a view, defaults omitted. An empty query is written as `q=`. */
export function serializeAuditView({
  q,
  range,
  sort,
  tz,
  group,
  event,
}: AuditView): URLSearchParams {
  const params = new URLSearchParams();
  if (q !== AUDIT_DEFAULT_QUERY) params.set('q', q);
  if (!('preset' in range)) {
    params.set('from', range.from);
    params.set('to', range.to);
    const { zoomedFrom: outer } = range;
    if (outer) params.set('zoomed', 'preset' in outer ? outer.preset : `${outer.from}/${outer.to}`);
  } else if (range.preset !== AUDIT_DEFAULT_PRESET) {
    params.set('range', range.preset);
  }
  if (sort !== 'desc') params.set('sort', sort);
  if (tz !== 'eve') params.set('tz', tz);
  if (!group) params.set('group', 'off');
  if (event !== null) params.set('event', event);
  return params;
}

/** The instants a range covers. Null is an open end: a preset never has an upper bound. */
export function auditRangeBounds(
  range: AuditRange,
  now: Date,
): { from: Date | null; to: Date | null } {
  if (!('preset' in range)) return { from: new Date(range.from), to: new Date(range.to) };
  const length = PRESET_MS[range.preset];
  return { from: length === null ? null : new Date(now.getTime() - length), to: null };
}

/**
 * The position of an event in the log, for the `cursor` and `after` parameters.
 * Events are ordered by time, then id: ids alone do not follow commit order.
 */
export function auditCursor({ occurredAt, id }: { occurredAt: string; id: string }): string {
  return `${occurredAt}_${id}`;
}

/** Null when the text is not a position `auditCursor` could have written. */
export function parseAuditCursor(cursor: string): { occurredAt: string; id: string } | null {
  const [instant = '', id = '', ...rest] = cursor.split('_');
  const occurredAt = toAuditInstant(instant);
  if (occurredAt === null || rest.length > 0 || !isAuditEventId(id)) return null;
  return { occurredAt, id };
}

/** Whether the text is a number that fits an event id, a Postgres `bigint`. */
export function isAuditEventId(text: string): boolean {
  return /^\d{1,19}$/.test(text) && BigInt(text) <= MAX_EVENT_ID;
}

/** The tokens of a query string, in order. `token` is the text as written. */
function* tokensOf(q: string) {
  let at = 0;
  for (;;) {
    while (at < q.length && /\s/.test(q[at]!)) at += 1;
    if (at >= q.length) return;

    const start = at;
    TOKEN.lastIndex = start;
    const [token, minus, key, quoted, closing, plain] = TOKEN.exec(q)!;
    at = TOKEN.lastIndex;
    yield {
      start,
      token,
      exclude: minus === '-',
      key: key?.toLowerCase(),
      value: (quoted?.replace(/\\(["\\])/g, '$1') ?? plain ?? '').trim(),
      isUnclosed: quoted !== undefined && !closing,
    };
  }
}

/** The filter, or the message saying why there is none. */
function toFilter(key: string, value: string, exclude: boolean): AuditFilter | string {
  const known = FILTER_KEYS.find((k) => k === key);
  if (known === undefined) {
    return `Unknown filter "${key}". Use ${FILTER_KEYS.join(', ')}, or put the text in quotes to search for it.`;
  }
  if (!value) return `"${key}:" needs a value right after the colon.`;

  const lower = value.toLowerCase();
  switch (known) {
    case 'actor':
    case 'system':
    case 'sig':
      return { key: known, value, exclude };
    case 'type': {
      const type = SUBJECT_TYPES.find((t) => t === lower);
      return type ? { key: known, value: type, exclude } : oneOf(known, value, SUBJECT_TYPES);
    }
    case 'action': {
      const action = ACTIONS.find((a) => a === lower);
      return action ? { key: known, value: action, exclude } : oneOf(known, value, ACTIONS);
    }
    case 'source': {
      const source = SOURCES.find((s) => s === lower);
      return source ? { key: known, value: source, exclude } : oneOf(known, value, SOURCES);
    }
    case 'field': {
      const field = FIELD_KEYS.find(
        (k) => k === lower || AUDIT_FIELD_LABELS[k].toLowerCase() === lower,
      );
      return field ? { key: known, value: field, exclude } : oneOf(known, value, FIELD_KEYS);
    }
    default:
      return known satisfies never;
  }
}

function oneOf(key: AuditFilterKey, value: string, allowed: readonly string[]): string {
  return `"${value}" is not a ${key}. Use one of: ${allowed.join(', ')}.`;
}

function needsQuotes(value: string): boolean {
  return /\s|^"/.test(value);
}

function quoteIf(quote: boolean, value: string): string {
  return quote ? `"${value.replace(/["\\]/g, '\\$&')}"` : value;
}

const isoInstant = z.iso.datetime({ offset: true });

/**
 * An ISO instant with `Z` or an offset, normalised to UTC milliseconds, so that two of
 * them compare as strings. Null when it is malformed or Postgres would refuse it.
 */
export function toAuditInstant(raw: string): string | null {
  if (!isoInstant.safeParse(raw).success) return null;
  // Year 0 is valid ISO, but Postgres refuses it. An offset can move a time past year 9999.
  const date = new Date(raw);
  return date.getTime() >= 0 && date.getTime() <= MAX_INSTANT ? date.toISOString() : null;
}
