## audit/summary/route.ts

**Purpose:** `GET /api/map/[mapId]/audit/summary`: the histogram and facet counts of the audit log for a view. Read-only.
**File:** `src/app/api/map/[mapId]/audit/summary/route.ts`

### GET
Returns `{ ok: true, data: AuditSummary & { now: string, actorsHidden?: true } }`. `now` is the server's clock, and the end of a range that has none. See `src/lib/map/auditSummary.md` for what is counted.

**Access:** the `audit_view` capability via `requireMapCapability` (401 / 404 / 403 as for the event list).

**Query params:** the view as the page URL carries it: `q`, and `range` or `from` + `to`.

**Errors:** 400 with `{ ok: false, error, errors: AuditQueryError[] }`, as for the event list.

**Blackout:** while it restricts the viewer, `actor:` filters are ignored, pilot names find nothing, `facets.pilots` is null and `actorsHidden` is true.
