## audit/events/[eventId]/route.ts

**Purpose:** `GET /api/map/[mapId]/audit/events/[eventId]`: one audit event with everything stored about it, for the detail panel. Read-only.
**File:** `src/app/api/map/[mapId]/audit/events/[eventId]/route.ts`

### GET
Returns `{ ok: true, data: { row: AuditLogRow, payload, audit: AuditExtras | null, now: string, actorsHidden?: true } }`. `payload` is as stored, in the shape current when it was written. `now` is the server's clock.

**Access:** the `audit_view` capability via `requireMapCapability` (401 / 404 / 403 as for the event list).

**Errors:** 400 for a malformed event id, 404 when this map has no such event or it is a canvas drag, which the log never shows.

**Blackout:** while it restricts the viewer, `row` has no `actor`, `payload` lacks the keys that name a character, `audit.jumps` entries lack the pilot id `c`, and `actorsHidden` is true.
