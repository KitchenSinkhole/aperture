## structureIntelNotify.ts

**Purpose:** Fans structure-intel create, update and delete to every map that shows the row's system and matches the row's tenancy, without writing `ap_map_event`.
**File:** `src/lib/structures/structureIntelNotify.ts`

---

### notifyStructureIntelChange(args): Promise<void>
After a structure mutation, resolves affected map ids (visible `ap_map_system` row for `systemId`, map not soft-deleted, map owner matches the structure's `IntelScopeOwner`), then publishes `{ task: 'structureIntel', load }` on each `map:<id>` channel via direct `pg_notify`. `load` carries `eventId` from `nextTransientEventId`, `kind` (`create` | `update` | `delete`), `structureId`, `systemId`, and `data` (v1-shaped structure DTO from `withTypeName`) except on delete.

**Parameters:**
- `kind` — create, update or delete.
- `structure` — post-change row; null on delete.
- `structureId` — row id.
- `systemId` — EVE solar-system id.
- `scope` — row tenancy (`IntelScopeOwner`).

### Depends On
- `src/lib/structures/mutations.ts` — called after successful create, update and delete transactions.
- `src/lib/realtime/bus.ts` — routes `structureIntel` to listeners; session `wsServer` drops it; `appWsServer` forwards when the token has `structures` scope.