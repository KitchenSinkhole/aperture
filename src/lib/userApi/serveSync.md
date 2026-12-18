## serveSync.ts

**Purpose:** `GET /api/v1/sync` handler body — effective per-map sync intervals for linked apps.
**File:** `src/lib/userApi/serveSync.ts`

---

### serveUserApiSync(request, record): UserApiServed
Returns `{ ok, data: { sync, bounds }, generatedAt }` with defaults merged from `ap_map.api_sync`, bounds from `aperture.config.ts`, and a weak `ETag` (sha256 slice, matching `handler.ts`).