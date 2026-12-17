## socketTicket.ts

**Purpose:** Single-use WebSocket upgrade tickets for `/ws/app` when clients cannot send `Authorization` on the upgrade.
**File:** `src/lib/userApi/socketTicket.ts`

No `import 'server-only'`: loaded from `appWsServer.ts` on the `server.ts` path.

---

### socketTicketsIssuedThisWindow(tokenId, now?): number
In-memory count of tickets reserved this rate window for one token.

---

### mintUserApiSocketTicket(record): Promise\<UserApiMutationOutcome\>
Reserves a slot in the per-token window counter, then inserts `ap_user_api_socket_ticket` (rolls the counter back on insert failure). Enforces `USER_API_SOCKET_TICKETS_MAX_PER_TOKEN`. Returns the raw ticket once in `data.ticket`.

---

### consumeUserApiSocketTicket(rawTicket): Promise\<{ tokenId, mapId } | null\>
Atomic consume used at WS upgrade; null when unknown, expired or reused.