## map.ts (server actions)

**Purpose:** Low-frequency, user-initiated map mutations (create / soft-delete / settings) as Next.js Server Actions. Each validates input, lands one `ap_map_event` via `commitMapEvent`, and `revalidatePath('/maps')`.
**File:** `src/app/(app)/actions/map.ts`

---

### createMapAction(input: CreateMapInput): Promise<ActionResult<MapEventPayload>>
Validates `{ name, scope, type }` (Zod), then gates on `canCreateMap(characterId, type)` (derived authority: private → any active character; corp → a Director; alliance → an executor-corp Director; admin overrides). A denial answers with the copy for that type, naming the requirement it failed. Resolves the owner FK to match `type` from the actor's affiliation. Pre-allocates the `ap_map.id` from its sequence (needed as both the event `map_id` FK and the payload `id` before the row exists — mirrors the `eventId` pre-allocation in `commitMapEvent`), inserts the map, and emits `map.create`. New map id is in `data.id`. Revalidates `/maps` on success.

### deleteMapAction(mapId: string): Promise<ActionResult<MapEventPayload>>
Gates on `requireMapCapability(session, id, 'map_delete')` (manager implicitly, or a corp title delegated the capability). Two-phase soft-delete: sets `deleted_at = now()` (cron purges later — never a hard delete here) on the matching non-deleted map. Throws (→ `{ ok: false }`) if the map is missing or already deleted. Emits `map.delete` → `{ id, deletedAt }`. On success drops the map's cached user API authorisations (`invalidateUserApiMap`), so its tokens answer 401 on their next request. Revalidates `/maps`.

### updateMapSettingsAction(input: UpdateMapSettingsInput): Promise<ActionResult<MapEventPayload>>
Validates `{ mapId, name?, deleteExpiredConnections?, deleteEolConnections?, autoEolConnections?, trackAbyssalJumps?, tagScheme?, homeMapSystemId?, exemptHomeStaticFromTag? }`. Gates on `requireMapCapability(session, id, 'settings_manage')` (manager implicitly, or a corp title delegated the capability) — map settings are a management surface, **not** the view-level `map_update` content right. Tagging fields (`tagScheme`/`homeMapSystemId`/`exemptHomeStaticFromTag`) ride the same authority; a non-null `homeMapSystemId` is validated to be a visible system on the map. `homeMapSystemId` is echoed in the `map.update` payload when its value really changes, so open canvases follow it live; `tagScheme` and `exemptHomeStaticFromTag` persist but are **not** echoed (they propagate on next load). Updates only the keys present (presence via `in`, so `false` is honored). Emits `map.update` → `{ id, ...changed }`, with the previous name and behavior flags of every submitted key, unchanged ones included, in the event's `audit.prev`; a tagging-only save records none. After a tagging-touching save it runs `applyHomeStaticExemption` (reconciles the ABC home-static exemption as separate `system.update` events; no-op for non-ABC maps). Revalidates `/maps`.

---

### type CreateMapInput / UpdateMapSettingsInput
Zod input shapes for the create / settings actions.

### Depends On
- `requireSession` (`@/lib/session`) — auth gate + audit `characterId`.
- `canCreateMap` / `requireMapCapability` (`@/lib/auth/rights`) — create gate / delete + settings capability gates.
- `commitMapEvent` (`@/lib/map/mutations/core`) — the single commit primitive.
- `invalidateUserApiMap` (`@/lib/userApi/authorize`) — drops a deleted map's cached token authorisations.
- `apMap` (Drizzle schema); `mapScope` / `mapType` enums for validation.
- `mapEventPayloadSchema` variants `map.create` / `map.delete` / `map.update`.
