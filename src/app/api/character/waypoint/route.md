## route.ts (POST /api/character/waypoint)

**Purpose:** Replace the autopilot route of one of the signed-in user's own characters with one or more systems, via ESI. A side-effect call into the EVE client — writes **no** `ap_map_event`.
**File:** `src/app/api/character/waypoint/route.ts`

---

### POST(request: NextRequest)
Backs the map's "Set destination" context-menu action and the Routes panel's destination and waypoint menus.

- `runtime = 'nodejs'`.
- Requires a session (`getSession`); 401 when unauthenticated.
- Body (Zod): `{ characterId: number, destinationIds: number[] }` — positive ints; `destinationIds` holds 1–50 EVE solar-system ids in travel order, on the map or off it. Invalid JSON / shape → 400.
- Ownership: `assertCharacterOwnership(BigInt(characterId), session.userId)` → 403 when the character isn't the user's (or isn't `active`).
- Calls `esiCall('setWaypoint', { schema: z.null(), characterId, query: { destination_id, add_to_beginning: false, clear_other_waypoints } })` once per id, sequentially in the order given. Only the first call clears, so the listed systems **replace** the character's route. The 204 reply decodes as `null`.
- Returns `{ ok: true }`. On `EsiTokenError` or `EsiHttpError` 401/403 (token predates the `esi-ui.write_waypoint.v1` scope) → `{ ok: false, error: 'Sign out and back in to enable Set destination.' }` (status 400). On `EsiTokenTransientError` (the SSO token endpoint is unreachable, so the token is still good) → a retry-later message at status 503. Any other failure → generic 502.
- Requests for one character run one at a time, in the order they pass the ownership check, so each leaves a route built from its own list alone. A failed request does not hold up the next. At most three may be running or waiting per character; a further one is refused with status 429 before any ESI call.
- The first failed call stops the sequence. When earlier waypoints have already been set, the error opens with `Only X of N waypoints were set.`

### Depends On
- `@/lib/session` — `getSession`, `assertCharacterOwnership`.
- `@/lib/esi/client` — `esiCall`, `EsiHttpError`, `EsiTokenError`, `EsiTokenTransientError`.
- Scope `esi-ui.write_waypoint.v1` (declared in `aperture.config.ts` `ESI_SCOPES`).
