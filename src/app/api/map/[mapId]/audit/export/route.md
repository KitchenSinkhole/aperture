## audit/export/route.ts

**Purpose:** `GET /api/map/[mapId]/audit/export`: the audit log of a view as a CSV or JSON file. Read-only.
**File:** `src/app/api/map/[mapId]/audit/export/route.ts`

### GET
Answers with an attachment that holds the events the event list gives for the view, in its order, `AUDIT_EXPORT_LIMIT` at most. Beyond that the last ones in the view's order are left out.

- `csv`: UTF-8 with a byte order mark. Columns: EVE time, Actor, Acting as, Source, Action, Target, Changes, Details, Kind, Event ID. Automation leaves the actor columns empty, and a deleted pilot's Actor reads "Deleted pilot". A `'` stands before any text that a spreadsheet could run as a formula, whether it splits the file on commas, `;` or tabs. The file does not say whether events were left out.
- `json`: `{ now: string, actorsHidden?: true, isComplete: boolean, rows: AuditLogRow[] }`. `isComplete` is false when events were left out.

**Access:** the `audit_view` capability via `requireMapCapability` (401 / 404 / 403 as for the event list).

**Query params:** the view as the page URL carries it (`q`, `range` or `from` + `to`, `sort`), and `format`, `csv` or `json`, which is required.

**Errors:** 400 with `{ ok: false, error, errors: AuditQueryError[] }`, as for the event list.

**Blackout:** while it restricts the viewer, the CSV has no actor columns and JSON rows no `actor`, `actor:` filters are ignored and pilot names find nothing. Neither format ever carries a connection's jumps.
