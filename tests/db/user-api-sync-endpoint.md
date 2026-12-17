## user-api-sync-endpoint.test.ts

**Purpose:** `GET /api/v1/sync` and `ap_map.api_sync` overrides against real Postgres.
**File:** `tests/db/user-api-sync-endpoint.test.ts`

Gated on `RUN_DB_TESTS=1`. Run:

```bash
docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test user-api-sync-endpoint
```