## structuresApi.ts

**Purpose:** Read and write handlers for structure intel on `/api/v1/structures*`.
**File:** `src/lib/userApi/structuresApi.ts`

`import 'server-only'`. Reads require `structures`; writes require `structures_write`. Tenancy for creates and visibility for item routes follow `requireIntelTenant` / `scopeAdmits` on the account main. Writes pass `viaClient` from the token's device client when set.

---

### serveUserApiStructures(request, record): UserApiServe
`GET /api/v1/structures?systemId=`. Returns structure intel rows the main may see on the token's map for one on-map EVE `systemId`. Missing or invalid `systemId` → `400`; system not on map or viewer outside map tenancy → `404`. Weak `ETag` is a digest of the serialised `data` array.

### serveUserApiStructureCreate(request, record): Promise<UserApiMutationOutcome>
`POST /api/v1/structures`. Body: `systemId`, `name`, `structureTypeId`, optional owner corp fields and `notes`. Row scope is derived from map tenancy. Returns the created row as a `StructureIntel`-shaped DTO (`withTypeName`).

### serveUserApiStructureUpdate(request, record, ctx?): Promise<UserApiMutationOutcome>
`PATCH /api/v1/structures/[structureId]`. Requires map intel tenancy (`404` when refused, matching GET). Loads the row's `systemId` and refuses when that system is not visible on the map. Partial update; `404` when the row is invisible to the main.

### serveUserApiStructureDelete(request, record, ctx?): Promise<UserApiMutationOutcome>
`DELETE /api/v1/structures/[structureId]`. Same tenancy and on-map system checks as PATCH. Hard-deletes when visible; returns `{ id }`.

### Depends On
- `src/lib/structures/mutations.ts`, `src/lib/structures/guard.ts`, `src/lib/structures/read.ts`, `./mutationHelpers`.