## selfRevoke.ts

**Purpose:** Handler for `DELETE /api/v1/token` — the token owner revokes the presented bearer token.
**File:** `src/lib/userApi/selfRevoke.ts`

`import 'server-only'`.

---

### serveUserApiSelfRevoke(record: UserApiTokenRecord): Promise<UserApiMutationOutcome>
Locks the token row, sets `revoked_at` / `revoked_reason: creator` / `revoked_by_character_id` to the account main, and commits one `api.token_revoked` map event. Idempotent when already revoked (204, no second event). Requires a live main that still passes access checks; otherwise `403 access_lost`. Calls `invalidateUserApiToken` after commit (closes `/ws/app` sockets with `4001`).

**Returns:** `204` with an empty body on success.

### Depends On
- `@/lib/map/mutations/core` (`commitMapEvent`), `@/lib/userApi/authorize` (`invalidateUserApiToken`), `@/db/schema` (`ap_map_api_token`).