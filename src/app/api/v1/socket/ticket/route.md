## route.ts — POST /api/v1/socket/ticket

**Purpose:** Mints a short-lived, single-use ticket so a client can open `WSS /ws/app` without putting the bearer token in the upgrade query string.
**File:** `src/app/api/v1/socket/ticket/route.ts`

### POST / OPTIONS
Exported through `userApiMutationRoute('socket-ticket', null, …)` (`src/lib/userApi/handler.ts`). Bearer token only; any live token may call it. Subject to REST rate limits and `USER_API_SOCKET_TICKETS_MAX_PER_TOKEN` per window.

**Response:** `{ ok: true, data: { ticket, expiresAt }, generatedAt }` on success.

### Depends On
- `userApiMutationRoute`, `mintUserApiSocketTicket` (`src/lib/userApi/socketTicket.ts`).