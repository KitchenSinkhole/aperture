## audit/events/route.ts

**Purpose:** `GET /api/map/[mapId]/audit/events`: one keyset page of the audit log for a view. Read-only.
**File:** `src/app/api/map/[mapId]/audit/events/route.ts`

### GET
Returns `{ ok: true, data: { rows: AuditLogRow[], nextCursor: string | null, now: string, actorsHidden?: true } }`. `now` is the server's clock.

**Access:** the `audit_view` capability via `requireMapCapability`: 401 without a session, 404 for a missing or unviewable map, 403 for a viewer without the capability.

**Query params:** the view as the page URL carries it (`q`, `range` or `from` + `to`, `sort`; see `src/lib/map/auditQuery.md`), plus:
- `cursor`: the previous page's `nextCursor`.
- `after`: an `auditCursor`; only events newer than it are returned. Page through a long answer by adding `cursor`.
- `limit`: 100 by default, capped at 200.

**Errors:** 400 with `{ ok: false, error, errors: AuditQueryError[] }` for any parameter or query part that cannot be read. Nothing is run without the broken part.

**Blackout:** while it restricts the viewer, rows carry no `actor`, `actor:` filters are ignored, pilot names find nothing and `actorsHidden` is true.
