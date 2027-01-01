## auditFeed.ts

**Purpose:** Read layer of the audit log: turns a parsed query, a range and a sort into keyset pages of structured rows, and reads one event in full.
**File:** `src/lib/map/auditFeed.ts`

`import 'server-only'`. Assumes the caller has checked `audit_view` and does no scoping beyond `mapId`. Row types (`AuditLogRow`, `AuditLogPage`, `AuditLogEvent`) live in `src/types/index.ts`.

Every read takes `hideActors` (Blackout restricts the viewer). With it set, rows have no `actor`, `actor:` filters are ignored, free text does not match pilot names, a token event does not name the token's owner, and event detail loses character names and ids.

Events from before the audit columns existed are found by system, field and text only once `audit:backfill` has filled the columns.

---

### readAuditRequest(params, now): { ok: true; request } | { ok: false; errors }
Reads `q`, the range and `sort` from URL parameters into `{ query, from, to, sort }`, with presets counted back from `now`. Any parameter or query part that cannot be read, or a query Postgres cannot hold, gives `errors` and no request.

---

### auditConditions(selection: AuditSelection): Promise<SQL[]>
Conditions on `ap_map_event` that, ANDed, select exactly the events the log shows for `{ mapId, query, from, to, hideActors }`. Canvas drags are left out. Names in the query are resolved to ids first, so the conditions touch no other table.

- The same key twice is OR; different keys, exclusions and words are AND. An exclusion keeps rows that lack the field it tests.
- `from` and `to` are both inclusive. Events are stored to the millisecond.
- `actor` and `system` mean the one whose whole name is given if there is one, else every name containing the value.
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
One event as a row, with its payload as stored and its `audit` extras. Null when the map has no such event or it is a canvas drag. With actors hidden, payload keys that name a character are dropped at any depth, and jumps lose their pilot id.

---

### Rows
- The actor is the main of the acting character's account as of now, with the acting character beside it. It is null for automation.
- System names and a token owner's name are resolved at read time, in one query each per page.
- A payload no known schema reads is shown with its kind as `verb`, an empty `noun`, and no subject id, targets or changes.
