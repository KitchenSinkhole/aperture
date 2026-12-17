## socketTicket.ts

**Purpose:** Single-use WebSocket upgrade tickets for `/ws/app` when clients cannot send `Authorization` on the upgrade.
**File:** `src/lib/userApi/socketTicket.ts`

---

### mintUserApiSocketTicket(record, ticketsThisWindow): Promise\<UserApiMutationOutcome\>
Inserts `ap_user_api_socket_ticket` with a sha256 hash of the random ticket returned once in `data.ticket`.

---

### consumeUserApiSocketTicket(rawTicket): Promise\<{ tokenId, mapId } | null\>
Atomic consume used at WS upgrade; null when unknown, expired or reused.