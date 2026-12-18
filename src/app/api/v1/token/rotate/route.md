## route.ts — POST /api/v1/token/rotate

**Purpose:** Atomically replaces a device-linked app token with a fresh bearer token on the same map, scopes, label and client.
**File:** `src/app/api/v1/token/rotate/route.ts`

### POST / OPTIONS
Exported through `userApiMutationRoute('token-rotate', null, …)` (`src/lib/userApi/handler.ts`). Bearer token only; no body. Manual tokens (`client` is null) are refused with `403` `invalid_request`. At most one rotation per token per hour (`USER_API_TOKEN_ROTATE_MIN_INTERVAL_MS`) in addition to standard rate limits.

**Response:** `{ ok: true, data: { token, mapId, scopes, expiresAt }, generatedAt }` — the raw new token is returned once; the presented token is revoked immediately and its `/ws/app` sockets close with `4001`.

### Depends On
- `userApiMutationRoute`, `serveUserApiTokenRotate` (`src/lib/userApi/rotate.ts`).