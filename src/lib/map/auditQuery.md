## auditQuery.ts

**Purpose:** Pure functions that parse the audit console's query string into typed filters and back, and encode the whole view to and from URL parameters.
**File:** `src/lib/map/auditQuery.ts`

Imports neither `server-only` nor the DB client, so the page and the API routes share it. Its types (`AuditQuery`, `AuditFilter`, `AuditQueryError`, `AuditRange`, `AuditView`) live in `src/types/index.ts`.

---

### parseAuditQuery(q: string): { query: AuditQuery; errors: AuditQueryError[] }
Splits a query into `key:value` filters and free text. Never throws.

**Returns:** `query` with every part that parsed, and one `{ token, message }` per part that did not. A rejected part is absent from `query`, so a query with errors must not be run: it would match more than was asked for.

**Grammar:**
- Keys, and the values of `type`, `action`, `source` and `field`, are case-insensitive. `field` takes a canonical key or its display label and yields the key.
- `actor`, `system`, `sig` and free text keep the case they were typed in. Lower-case them before matching.
- A quoted value may contain spaces, `\"` and `\\`. A quote opens only at the start of a word or right after `key:`; elsewhere it is literal.
- Quoted free text is one phrase and is never read as a filter: `"is:flagged"` searches for that text.
- `-` excludes filters only. On free text it is a literal character, so `-331` finds part of a signature ID.
- A word is read as a filter when a letter-led name precedes its first colon, so `20:06` is free text and `https://...` is an unknown key.
- Errors: unknown key, missing value, a value outside a closed list, unclosed quote.
- Repeated terms are kept as written.

---

### auditFilterBeingTyped(q: string): { key: AuditSuggestKey; typed: string; exclude: boolean; start: number } | null
The `actor`, `system` or `sig` filter at the very end of a query string, its value possibly empty or in an unclosed quote. `start` is its position, including a leading `-`. Null when the text ends in anything else, a space included.

---

### serializeAuditQuery(query: AuditQuery): string
The canonical string: filters first, then free text, quoted only where needed. Parsing it gives the same `AuditQuery`.

---

### withAuditFilter(query: AuditQuery, filter: AuditFilter): AuditQuery
The query with the filter added, replacing a filter on the same key and value with the opposite `exclude`. Returns the same object when the filter is already there.

---

### toggleAuditFilter(query: AuditQuery, filter: AuditFilter): AuditQuery
The query without the filter if it has it, else the result of `withAuditFilter`.

---

### isSameFilter(a: AuditFilter, b: AuditFilter): boolean
Whether two filters have the same key, exclusion and value, ignoring case.

---

### withAuditText(query: AuditQuery, text: string): AuditQuery
The query with a free-text phrase added. Returns the same object when the phrase is empty or already there.

---

### auditActorFilter(row: Pick<AuditLogRow, 'source' | 'actor'>, exclude?: boolean): AuditFilter | null
The filter that selects events by whoever made this one: `actor:` with the account main's name, or `source:automation`. Null for a pilot's event while actors are hidden, and for a deleted pilot's.

---

### auditActorName(row: Pick<AuditLogRow, 'source' | 'actor'>): string
Who made an event, as the log names them: the account main's name, "Automation", "Deleted pilot", or "Hidden" while the row carries no actor.

---

### parseAuditView(params: Pick<URLSearchParams, 'get'>): { view: AuditView; errors: AuditQueryError[] }
Reads `q`, `range` or `from` + `to` (with `zoomed`), `sort`, `tz`, `group` and `event`. An unreadable parameter is reported and its default stands in `view`.

- An absent `q` gives `AUDIT_DEFAULT_QUERY`; an empty `q` stays empty, meaning no filters. `view.q` is the raw string, whose own errors come from `parseAuditQuery`.
- With no range parameter the range is the last 24 hours; unbounded is `range=all`.
- Bursts are grouped unless `group=off`.
- `from` and `to` win over `range`. Both are required, must carry `Z` or an offset, and are normalised to UTC, where they must lie in the years 1970 to 9999. A range that ends before it starts is an error.
- `zoomed` is read only beside `from` and `to`, into `range.zoomedFrom`: a preset, or `<from>/<to>`.

---

### serializeAuditView(view: AuditView): URLSearchParams
The view's parameters with defaults omitted. An empty query is written as `q=`.

---

### auditRangeBounds(range: AuditRange, now: Date): { from: Date | null; to: Date | null }
The instants a range covers, with null for an open end. A preset counts back from `now` and has no upper bound; `all` has neither bound.

---

### auditCursor({ occurredAt, id }): string
The position of an event in the log, for the `cursor` and `after` parameters of the event route. Any row's `occurredAt` and `id` will do, as will an instant with id `0`. Events are ordered by time, then id, because ids alone do not follow commit order.

---

### parseAuditCursor(cursor: string): { occurredAt: string; id: string } | null
Reads a cursor back, or returns null when it is malformed.

---

### isAuditEventId(text: string): boolean
Whether the text is a number that fits an event id (a Postgres `bigint`).

---

### toAuditInstant(raw: string): string | null
An ISO instant with `Z` or an offset as UTC with milliseconds, or null when it is malformed or outside the years 1970 to 9999.

---

### Constants
- `AUDIT_DEFAULT_QUERY`: `-source:automation`.
- `AUDIT_DEFAULT_PRESET`: `24h`.
- `AUDIT_EXPORT_LIMIT`: the most events one export holds.
- `AUDIT_RANGE_PRESETS`: every preset, shortest first, `all` last.
- `AUDIT_SUGGEST_KEYS`: the filter keys whose values the log can suggest.
