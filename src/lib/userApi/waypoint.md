## waypoint.ts

**Purpose:** `POST /api/v1/character/waypoint` — sets the linking account main character's ESI autopilot destination to a solar system on the token map (base link, no extra API scope).
**File:** `src/lib/userApi/waypoint.ts`

Logs at info on success; maps missing `esi-ui.write_waypoint.v1` to `403 esi_scope_missing`.