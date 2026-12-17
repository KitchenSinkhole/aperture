## appWsServer.ts

**Purpose:** Node-runtime WebSocket upgrade path at `WS_APP_PATH` for linked apps; fans bus messages as user-API-shaped JSON frames.
**File:** `src/lib/realtime/appWsServer.ts`

---

### attachAppWsServer(httpServer: HttpServer): WebSocketServer
Registers a third `noServer` `WebSocketServer` on the shared HTTP server's `upgrade` event when `pathname === WS_APP_PATH`.

**Admission at upgrade:**
- `allowAppUpgrade` on the client IP → rejected upgrade when over cap.
- Resolve token hash from `Authorization: Bearer apu_…` or from `?ticket=` via `consumeUserApiSocketTicket` and a lookup of `ap_map_api_token.token_hash`.
- `decideUserApiAccess` → `401` before upgrade when invalid; `403` when forbidden (API off, lost access).
- When `appSocketCount(tokenId) >= APP_WS_MAX_PER_TOKEN`, the upgrade completes then the socket closes with code `4008`.

**On connect:** subscribes to `bus.subscribe(mapId, …)`, translates each message through `translateBusMessageForApp`, sends JSON on the wire, registers in `appSockets`, and sends `{ type: 'connected', mapId, build }`. Inbound client frames are ignored (broadcast-only).

**Heartbeat:** shared `WS_HEARTBEAT_MS` ping/pong; re-runs `authorizeHash` and closes with `4001` (invalid/revoked) or `4003` (forbidden) when standing changes.

### closeAppSocketsWhenTokenInvalidated(tokenId: bigint): void
Closes every app socket for `tokenId` with `4001`. Re-export convenience around `closeAppSocketsForToken`.

### Depends On
- `ws`, `@/lib/userApi/authorize`, `@/lib/userApi/appWsTranslate`, `@/lib/userApi/socketTicket`, `@/lib/userApi/token`, `./bus`, `./appSockets`, `aperture.config`.

### Notes
- No `import 'server-only'` — loaded by `server.ts` outside Next's bundler.
- Wired from `attachWsServer` in `wsServer.ts`.