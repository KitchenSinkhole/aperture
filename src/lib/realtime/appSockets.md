## appSockets.ts

**Purpose:** Per-token connection cap, the live-socket registry, and invalidation hooks for user-API app WebSockets (`/ws/app`).
**File:** `src/lib/realtime/appSockets.ts`

---

### allowAppUpgrade(clientKey: string, now?: number): boolean
Fixed-window rate limiter on the app WS upgrade handshake, reusing the public upgrade window constants (`PUBLIC_WS_UPGRADE_WINDOW_MS`, per-IP and global caps).

---

### appSocketCount(tokenId: bigint): number
Live app socket count for one bearer token.

---

### registerAppSocket(tokenId: bigint, close: CloseFn): 'ok' | 'at_cap' | (() => void)
Registers a live app socket. Adds the close callback first; returns `'at_cap'` and rolls back when count would exceed `APP_WS_MAX_PER_TOKEN`, otherwise returns a deregister function.

---

### closeAppSocketsForToken(tokenId: bigint, code: number, reason?: string): void
Ends every live `/ws/app` socket for one token with the given close code. Called from `invalidateUserApiToken` (`4001`).

---

### setAppWsInvalidationHooks(hooks): void
Registered by `attachAppWsServer`. `onMapInvalidated`, `onAccountInvalidated`, and `onAuthCacheCleared` trigger immediate re-authorisation of affected sockets (close `4003` / `4001` or refresh standing).

### notifyAppWsMapInvalidated / notifyAppWsAccountInvalidated / notifyAppWsAuthCacheCleared
Called from `invalidateUserApiMap`, `invalidateUserApiAccount`, and `clearUserApiAuthCache` in `authorize.ts`.

### Notes
- `globalThis`-pinned singleton; no `import 'server-only'` (loaded from `server.ts`).