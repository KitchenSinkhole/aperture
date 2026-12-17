## appSockets.ts

**Purpose:** Per-token connection cap and the live-socket registry for user-API app WebSockets (`/ws/app`).
**File:** `src/lib/realtime/appSockets.ts`

---

### allowAppUpgrade(clientKey: string, now?: number): boolean
Fixed-window rate limiter on the app WS upgrade handshake, reusing the public upgrade window constants (`PUBLIC_WS_UPGRADE_WINDOW_MS`, per-IP and global caps).

**Parameters:**
- `clientKey` — caller address from `clientIpOfNodeRequest`.
- `now` — injectable clock for tests.

**Returns:** `false` when either cap is exceeded for the window.

---

### appSocketCount(tokenId: bigint): number
Live app socket count for one bearer token — checked against `APP_WS_MAX_PER_TOKEN` at upgrade.

---

### registerAppSocket(tokenId: bigint, close: CloseFn): () => void
Registers a live app socket against its token id. Returns a deregister function for the socket's close handler.

**Parameters:**
- `tokenId` — `ap_map_api_token.id` the connection is authorised as.
- `close` — closes the socket with a WebSocket code; used by `closeAppSocketsForToken`.

---

### closeAppSocketsForToken(tokenId: bigint, code: number, reason?: string): void
Ends every live `/ws/app` socket for one token with the given close code. Called from token invalidation (`invalidateUserApiToken`).

### Notes
- `globalThis`-pinned singleton; no `import 'server-only'` (loaded from `server.ts`).