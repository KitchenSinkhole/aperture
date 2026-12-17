## serveSync.ts

**Purpose:** `GET /api/v1/sync` handler body — effective per-map sync intervals for linked apps.
**File:** `src/lib/userApi/serveSync.ts`

---

### serveUserApiSync(request, record): UserApiServed
Returns `{ ok, data, generatedAt }` with defaults merged from `ap_map.api_sync` and a weak ETag for conditional requests.