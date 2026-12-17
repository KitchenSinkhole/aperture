## route.ts (systems/[systemId])

**Purpose:** `PATCH` and `DELETE /api/v1/systems/[systemId]` (`systems_write`).
**File:** `src/app/api/v1/systems/[systemId]/route.ts`

`[systemId]` is `ap_map_system.id` from `GET /api/v1/map`, not the EVE solar-system id.

**Depends on:** `userApiMutationRoute`, `systemsWrite.ts`.