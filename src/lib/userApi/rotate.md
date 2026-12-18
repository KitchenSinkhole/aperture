## rotate.ts

**Purpose:** Silent bearer-token renewal for linked apps via `POST /api/v1/token/rotate`.
**File:** `src/lib/userApi/rotate.ts`

---

### serveUserApiTokenRotate(record): Promise\<UserApiMutationOutcome\>
In one transaction: locks the old row, commits `api.token_revoked`, revokes the old token, mints a successor (same label, **effective** scopes, client), commits `api.token_created`, and sets `rotated_from_token_id` on the new row. Revoking before mint avoids the per-map live-token cap. At most one rotation per account, map and client per hour (checked in Postgres via recent `rotated_from_token_id` rows). Maps mint failures to `403`/`400` codes; `401 invalid_token` only when the presented row is missing or already revoked. `via.client` is attributed when the token has a device client. Calls `invalidateUserApiToken` after commit (closes `/ws/app` with `4001`).