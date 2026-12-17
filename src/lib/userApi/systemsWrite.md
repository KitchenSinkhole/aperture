## systemsWrite.ts

**Purpose:** Serve handlers for placing, editing and removing map systems on `/api/v1/systems*`.
**File:** `src/lib/userApi/systemsWrite.ts`

`import 'server-only'`. Requires scope `systems_write`. The account main acts as `characterId`; optional `via.client` from `userApiVia(record)`.

---

### serveUserApiSystemCreate(request, record): Promise<UserApiMutationOutcome>
`POST /api/v1/systems`. Body: EVE `systemId` (positive integer), optional `positionX` / `positionY`. Delegates to `addSystem`. Invalidates the cached `map` projection on success.

### serveUserApiSystemUpdate(request, record, ctx?): Promise<UserApiMutationOutcome>
`PATCH /api/v1/systems/[systemId]`. Partial patch: `alias`, `tag`, `status`, `intelNotes`, `locked`, `rallyAt` (ISO datetime or null), position. Path `systemId` is the map system id (`ap_map_system.id`). Delegates to `updateSystem`.

### serveUserApiSystemDelete(request, record, ctx?): Promise<UserApiMutationOutcome>
`DELETE /api/v1/systems/[systemId]`. Sets `visible = false` via `removeSystem` (system row persists).

### Depends On
- `src/lib/map/mutations/systems.ts`, `./mutationHelpers`, `./cache`.