## connections.ts

**Purpose:** Connection-level map mutations (create / delete / update), each a single `commitMapEvent` call. Connections are hard-deleted on collapse (wormholes don't come back).
**File:** `src/lib/map/mutations/connections.ts`

---

### createConnection(input: CreateConnectionInput): Promise<ActionResult<MapEventPayload>>
Inserts one `ap_map_connection` row between two map systems. Validates both `sourceMapSystemId` and `targetMapSystemId` belong to `mapId` via `assertSystemOnMap` (`./tenancy`) before the insert — throws and rolls back on a foreign id; asserting both endpoints against the same `mapId` also guarantees the new edge cannot span two maps. Flag defaults: `massStatus = 'fresh'`, `jumpMassClass = null`, `eolStage = 'none'`, booleans `false`; `eol_at` is stamped, and `eol_source` set to `observed`, only when the connection is created at a non-`none` `eolStage`; a create at `none` leaves `eol_source` NULL, so the hole stays eligible for the age-based estimate. `confirmed_at` is always set to `now()` — every create (manual draw, sig link, stargate auto-link) is a fresh observation, so the row is born confirmed (dormancy is only applied later by `removeSystem` NULLing incident `wh` rows). Emits `connection.create` with the full edge body (id/source/target/scope/massStatus/jumpMassClass/eolStage/eolSource + flags). `confirmed_at` is not in the payload — the client never reads it; dormant rows are simply never sent.

**Parameters:**
- `input.sourceMapSystemId` / `input.targetMapSystemId` — endpoint `ap_map_system.id`s.
- `input.scope` — required `connection_scope` (wh|stargate|jumpbridge|abyssal).
- `input.massStatus`, `input.jumpMassClass`, `input.eolStage`, `input.preserveMass`, `input.isRolling`, `input.isStatic`, `input.sourceBubbled`, `input.targetBubbled` — optional flag overrides. `isStatic` designates the link as the source system's static; `sourceBubbled`/`targetBubbled` are the independent per-end "bubbled" markers.
- `input.mapId`, `input.characterId` — map + audit FK.
- `input.tx` — optional outer transaction (joined by `addSystemWithStargateLinks` to write the auto `stargate` gate links atomically with the system add); when passed, failures throw instead of returning `{ ok: false }`.

---

### deleteConnection(input: DeleteConnectionInput): Promise<ActionResult<MapEventPayload>>
Hard-deletes the `ap_map_connection` row matching `(connectionId, mapId)`; attached `ap_map_signature` rows and the mass log cascade. Throws (rolls back) if no matching row. Before the delete, on the same transaction, reads the death snapshot via `readConnectionDeathSnapshot` and records the logged jumps in the event's `audit.jumps` via `readConnectionJumps` (both `@/lib/map/connectionDeathSnapshot`). Emits `connection.delete` → `{ id, source, target, ...ConnectionDeathSnapshot }`, where `source`/`target` are the endpoint `ap_map_system.id`s captured from the deleted row (the audit/Discord surfaces resolve them to system names against the persistent `ap_map_system` rows — the connection itself is gone). Accepts optional `input.tx` to join an outer transaction (used by `bulkSignatures.ts` when tearing down WH connections orphaned by `removeOrphanedConnections`).

**Parameters:**
- `input.cause` — required: `'manual_removed'` (a user delete) or `'sig_orphaned'` (the paste orphan sweep). A `manual_removed` hole that is rolling or mass-critical records `rolled`.
- `input.removedBoundSigTypeIds` — optional `type_id`s of signatures bound to this connection that the caller already deleted in `tx`; they count toward the snapshot's `wormholeCode`.

---

### updateConnection(input: UpdateConnectionInput): Promise<ActionResult<MapEventPayload>>
Updates connection flags; only keys present in `input.patch` change (presence via `in`, so `null`/`false` are honored). Changing `eolStage` re-stamps `eol_at = now()` whenever the stage actually changes to a non-`none` value (so `eol → critical` restarts the 1h clock at the critical observation), preserves the existing stamp on a repeat of the same stage, and clears `eol_at` to null when set back to `none`. Any non-`none` `eolStage` in the patch stamps `eol_source = 'observed'` (a human write; only the auto-EOL cron writes `auto`). Setting `none` stamps `observed` over an `auto` estimate, and over a human EOL on a hole already due an estimate (`autoEolDueSql`), so the cron leaves a cleared hole alone, including a confirmed estimate; over a human EOL on a hole not yet due it stores NULL (the hole is never-staged again), and a repeat `none` keeps the row's source. Re-applying the current stage over an `auto` row is the confirming sighting: it flips to `observed` **and** re-stamps `eol_at` to now. A patch without `eolStage` leaves `eol_source` untouched. `eol_at` crosses the wire as an ISO string (or null) in the payload. Records the previous value of each edited field in `audit.prev`, read under the row lock the update takes, so concurrent edits each record the value they replaced; `bubble` holds only the edited ends. Emits `connection.update` → `{ id, source, target, ...changed }` (`eolStage` changes carry `eolAt` and the resulting `eolSource`, possibly null, with them) — the endpoint `ap_map_system.id`s ride every update (audit descriptors) so its history entry self-describes even after the connection is later hard-deleted.

**Parameters:**
- `input.patch` — `UpdateConnectionPatch`: `scope`, `massStatus`, `jumpMassClass`, `eolStage`, `preserveMass`, `isRolling`, `isStatic`, `sourceBubbled`, `targetBubbled` (all optional). Toggling `isStatic` on a Home-touching link drives the ABC home-static exemption reconcile in the PATCH route.

---

### type CreateConnectionInput / DeleteConnectionInput / UpdateConnectionInput / UpdateConnectionPatch
Input bags for the three helpers. Re-exported from `src/types/index.ts`.

### Depends On
- `commitMapEvent` (`./core`) — the single commit primitive.
- `readConnectionDeathSnapshot`, `readConnectionJumps` (`@/lib/map/connectionDeathSnapshot`) — the `connection.delete` snapshot and its jumps.
- `autoEolDueSql`, `readLifetimeAttributeId` (`@/lib/map/autoEolDue`) — whether a hole being cleared is already due an estimate.
- `apMapConnection` (Drizzle schema).
- `mapEventPayloadSchema` variants `connection.create` / `connection.delete` / `connection.update` (`@/lib/realtime/protocol`).
