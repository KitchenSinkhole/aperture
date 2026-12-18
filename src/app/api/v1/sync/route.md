## route.ts — GET /api/v1/sync

**Purpose:** Returns the map's effective linked-app poll intervals and allowed bounds for each data set.
**File:** `src/app/api/v1/sync/route.ts`

### GET / OPTIONS
Exported through `userApiRoute('sync', null, …)` (`src/lib/userApi/handler.ts`), which runs the whole request pipeline, shapes the envelope and headers, and answers the CORS preflight. Bearer token only; any live token may call it.

**Response:** `{ ok: true, data: { sync, bounds }, generatedAt }` from `serveUserApiSync` — effective intervals per data set (`resolveUserApiSyncConfig`) plus `USER_API_SYNC_BOUNDS` from `aperture.config.ts`. Weak `ETag` / `304` when `If-None-Match` matches.

### Depends On
- `userApiRoute`, `serveUserApiSync` (`src/lib/userApi/serveSync.ts`).