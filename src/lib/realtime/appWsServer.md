## appWsServer.ts

**Purpose:** Node-runtime WebSocket upgrade path at `WS_APP_PATH` for linked apps; fans bus messages as user-API-shaped JSON frames.
**File:** `src/lib/realtime/appWsServer.ts`

---

### attachAppWsServer(httpServer: HttpServer): WebSocketServer
Registers a third `noServer` `WebSocketServer` on the shared HTTP server's `upgrade` event when `pathname === WS_APP_PATH`.

**Admission at upgrade:** `allowAppUpgrade` → rejected upgrade when over cap. Token hash from bearer or single-use `?ticket=`. `decideUserApiAccess` → `401` / `403` before upgrade. Unexpected handler errors `socket.destroy()`. After upgrade, `registerAppSocket` closes with `4008` when over `APP_WS_MAX_PER_TOKEN`.

**On connect:** loads `ownCharacterIds` and `intelTenantAdmitted` (`requireIntelTenant`), subscribes to `bus.subscribe(mapId, …)` and `bus.onInstanceNotify` (standing fail-closed until refresh), translates through `translateBusMessageForApp`, sends `{ type: 'connected', mapId, build }`.

**Heartbeat:** `WS_HEARTBEAT_MS` ping/pong; re-runs access decision and refreshes standing; closes `4001` / `4003` when forbidden.

**Invalidation:** `setAppWsInvalidationHooks` re-authorises sockets when `invalidateUserApiMap`, `invalidateUserApiAccount`, or `clearUserApiAuthCache` run.

### closeAppSocketsWhenTokenInvalidated(tokenId: bigint): void
Closes every app socket for `tokenId` with `4001`.

### Depends On
- `ws`, `@/lib/userApi/authorize`, `@/lib/userApi/appWsTranslate`, `@/lib/structures/guard`, `@/lib/userApi/socketTicket`, `@/lib/userApi/token`, `./bus`, `./appSockets`, `aperture.config`.