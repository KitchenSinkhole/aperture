## audit/suggest/route.ts

**Purpose:** `GET /api/map/[mapId]/audit/suggest`: values for an audit filter while it is being typed. Read-only.
**File:** `src/app/api/map/[mapId]/audit/suggest/route.ts`

### GET
Returns `{ ok: true, data: AuditSuggestion[] }`, 10 at most.

**Access:** the `audit_view` capability via `requireMapCapability` (401 / 404 / 403 as for the event list).

**Query params:**
- `key`: `actor`, `system` or `sig`.
- `q`: the text typed so far, not a query. Empty or missing offers the most frequent values.
- `range` or `from` + `to`, as the page URL carries them.

**Errors:** 400 with `{ ok: false, error, errors: AuditQueryError[] }` for any parameter that cannot be read.

**Blackout:** while it restricts the viewer, there are no `actor` suggestions.
