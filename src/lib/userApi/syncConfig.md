## syncConfig.ts

**Purpose:** Per-map user API sync defaults, bounds, validation and resolution for linked apps.
**File:** `src/lib/userApi/syncConfig.ts`

---

### resolveUserApiSyncConfig(overrides): UserApiSyncConfig
Merges `ap_map.api_sync` partial overrides with `USER_API_SYNC_DEFAULTS` in `aperture.config.ts`, clamping intervals to `USER_API_SYNC_BOUNDS`. Invalid stored values fall back to defaults.

---

### sanitiseUserApiSyncOverrides(input): UserApiSyncOverrides | null
Zod-validates manager saves; returns `null` when nothing custom remains.

---

### userApiSyncChanged(before, after): boolean
Whether effective sync config differs.

---

### userApiSyncChangedSets(before, after): UserApiSyncDataSet[]
Data sets whose effective config changed — payload of `api.sync_changed`.

---

### userApiSyncConfigEqual(a, b): boolean
Compares two resolved configs.

---

### userApiSyncOverridesFromConfig(config): UserApiSyncOverrides | null
Builds the override blob to persist (keys that differ from defaults only).