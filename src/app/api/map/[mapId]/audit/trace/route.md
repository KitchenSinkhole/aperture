## audit/trace/route.ts

**Purpose:** `GET /api/map/[mapId]/audit/trace`: the lifespan of one system, connection, signature or note. Read-only.
**File:** `src/app/api/map/[mapId]/audit/trace/route.ts`

### GET
Returns `{ ok: true, data: AuditTrace & { now: string, actorsHidden?: true } }`. `now` is the server's clock, and the end of a life that goes on. See `src/lib/map/auditTrace.md` for what a trace holds.

**Access:** the `audit_view` capability via `requireMapCapability` (401 / 404 / 403 as for the event list).

**Query params:**
- `type`: `system`, `connection`, `signature` or `note`.
- `id`: the id of its row, as in a row's `subjectId`.
- `signatures`: `on` (default) or `off`, whether to include the signatures linked to a connection.
- `nearby`: `on` or `off` (default), whether to include everything in the end systems of a connection, or in a system.

**Errors:** 400 with `{ ok: false, error, errors: AuditQueryError[] }` for a parameter that cannot be read, 404 when this map has neither the entity nor an event of it.

**Blackout:** while it restricts the viewer, events have no `actor`, `people` is absent, a `connection` has `jumpsHidden` in place of its jumps, and `actorsHidden` is true.
