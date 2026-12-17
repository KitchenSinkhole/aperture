## connectionsWrite.ts

**Purpose:** Serve handlers for connection create, update and delete on `/api/v1/connections*`.
**File:** `src/lib/userApi/connectionsWrite.ts`

`import 'server-only'`. Requires scope `connections_write`. The account main acts as `characterId`; optional `via.client` comes from `userApiVia(record)` when the token has a device client id.

---

### serveUserApiConnectionCreate(request, record): Promise<UserApiMutationOutcome>
`POST /api/v1/connections`. Body: `source` and `target` (map system ids as digit strings), required `scope` (`connection_scope`), optional WH fields (`massStatus`, `jumpMassClass`, `eolStage`, `preserveMass`, `isRolling`, `isStatic`, `sourceBubbled`, `targetBubbled`). Delegates to `createConnection`. Invalidates the cached `map` projection on success.

### serveUserApiConnectionUpdate(request, record, ctx?): Promise<UserApiMutationOutcome>
`PATCH /api/v1/connections/[connectionId]`. Partial update of the same connection fields. Delegates to `updateConnection`.

### serveUserApiConnectionDelete(request, record, ctx?): Promise<UserApiMutationOutcome>
`DELETE /api/v1/connections/[connectionId]`. Hard-deletes the connection. Delegates to `deleteConnection`.

### Depends On
- `src/lib/map/mutations/connections.ts`, `./mutationHelpers`, `./cache` (`invalidateUserApiProjection`).