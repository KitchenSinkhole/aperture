## route.ts (connections/[connectionId])

**Purpose:** `PATCH` and `DELETE /api/v1/connections/[connectionId]` (`connections_write`).
**File:** `src/app/api/v1/connections/[connectionId]/route.ts`

`[connectionId]` is `ap_map_connection.id` from `GET /api/v1/map`.

**Depends on:** `userApiMutationRoute`, `connectionsWrite.ts`.