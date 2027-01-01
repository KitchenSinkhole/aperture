## auditFeed.ts

**Purpose:** Read layer of the audit log: turns a parsed query, a range and a sort into keyset pages of structured rows, and reads one event in full.
**File:** `src/lib/map/auditFeed.ts`

`import 'server-only'`. Assumes the caller has checked `audit_view` and does no scoping beyond `mapId`. Row types (`AuditLogRow`, `AuditLogPage`, `AuditLogEvent`) live in `src/types/index.ts`.

Every read takes `hideActors` (Blackout restricts the viewer). With it set, rows have no `actor`, `actor:` filters are ignored, free text does not match pilot names, a token event does not name the token's owner, and event detail loses character names and ids and a connection's jumps.

Events from before the audit columns existed are found by system, signature, field and text only once `audit:backfill` has filled the columns.

---

### readAuditRequest(params, now): { ok: true; request } | { ok: false; errors }
Reads `q`, the range and `sort` from URL parameters into `{ query, from, to, sort }`, with presets counted back from `now`. Any parameter or query part that cannot be read, or a query `auditTextError` refuses, gives `errors` and no request. Repeated terms are dropped, compared without case, and more than 20 different ones are an error.

---

### auditTextError(texts: string[]): AuditQueryError | null
Why the texts of one request cannot be searched for: together longer than 1000 characters, or holding a character Postgres text cannot. Null when they can.

---

### auditConditions(selection: AuditSelection): Promise<SQL[]>
Conditions on `ap_map_event` that, ANDed, select exactly the events the log shows for `{ mapId, query, from, to, hideActors }`. Canvas drags are left out. Names in the query are resolved to ids first, so the conditions touch no other table.

- The same key twice is OR; different keys, exclusions and words are AND. An exclusion keeps rows that lack the field it tests.
- `from` and `to` are both inclusive. Events are stored to the millisecond.
- `actor` and `system` mean the one whose whole name is given if this map's log (`actor`) or its systems, past and present (`system`), have one, else every name containing the value. An account is in the log if any of its characters has an event there, at any time.
- `actor` covers all characters of the matched accounts, by their accounts as of now.
- `sig` matches whole or partial IDs on signature events only.
- A word matches the search text, or the acting character's or its main's name.

---

### queryAuditLog(params: AuditFeedParams): Promise<AuditLogPage>
One page for a selection plus `sort`, `limit`, `cursor` and `after`. Pages on `(occurred_at, id)`.

- `cursor` continues after an event in the direction of `sort`.
- `after` keeps only events newer than an event whatever the sort, and combines with `cursor` to page through them.
- `limit` is not capped here.

---

### readAuditEvent({ mapId, eventId, hideActors }): Promise<AuditLogEvent | null>
One event as a row, with its payload as stored and its `audit` extras. Null when the map has no such event or it is a canvas drag. With actors hidden, payload keys that name a character are dropped at any depth, as is `lastAliveAt`, which can be the time of a jump, `audit` has no jumps, and every `connection.delete` has `jumpsHidden`, whether or not jumps are stored with it.

---

### selectAuditEvents(exec = db)
A Drizzle query over stored events that selects what `toAuditRows` needs of each, its stored payload, `audit.prev` and `audit.tags` included but not its jumps. It has no conditions of its own: the caller scopes it to a map. `exec` can be a transaction. `StoredAuditEvent` is one result.

---

### toAuditRows(events: StoredAuditEvent[], hideActors): Promise<AuditLogRow[]>
The rows the log shows for these events, in their order. A canvas drag yields no row.

---

### SQL helpers
Shared with `auditSummary.ts` and `auditTrace.ts`:
- `KIND_CLASS`: the subject type and action each event kind files under. A `map.delete` counts as `removed` here even when it is a restore.
- `isRestoringDelete`: condition for a `map.delete` that undoes one, whose action is `changed`.
- `isAutomatedEvent`: condition for an event no pilot made. An event whose pilot was deleted is not one.
- `isOneOf(column, ids)`: the column equals one of the ids.
- `contains(column, lowerCased)`: case-insensitive substring match, with no wildcards.

---

### Rows
- The actor is the main of the acting character's account as of now, with the acting character beside it. It is null for automation, and for a deleted pilot, whose events keep the source `pilot`.
- System names and classes and a token owner's name are resolved at read time, in one query each per page. Tags are those stored with the event, written as the map's present scheme has it.
- A payload no known schema reads is shown with its kind as `verb`, an empty `noun`, and no subject id, targets or changes.
