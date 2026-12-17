## device.ts

**Purpose:** Device-authorization flow for minting per-map user API tokens without pasting secrets into desktop apps.
**File:** `src/lib/userApi/device.ts`

### deviceVerificationOrigin(requestUrl, authUrl): string
Public origin for device verification links: normalized `AUTH_URL` (trailing slash stripped) when it parses as a URL, otherwise `new URL(requestUrl).origin`.

### serveUserApiDeviceStart
Starts a session: stores a hashed `device_code`, returns codes and verification URIs built from `deviceVerificationOrigin(request.url, env.AUTH_URL)`.

### serveUserApiDeviceToken
Polls by `deviceCode` only (RFC 8628). Answers `authorization_pending`, `slow_down` (429 with `retryAfterSec`), `expired_token`, `access_denied`, or returns the minted bearer token once on the first successful poll, then marks the session `consumed`.

### decideDeviceAuthorization(...)
Browser-side approve or deny. Deny transitions a pending session to `denied` and returns linked-map metadata with zero maps. Approval mints via `commitMapEvent` / `api.token_created`, stores the encrypted mint bundle on the row as `approved`, and leaves it for `serveUserApiDeviceToken` or `revealDeviceMintedTokens` to consume once.

### revealDeviceMintedTokens(userCode, userId)
Manual fallback: atomically consumes an `approved` session and returns decrypted token(s) for copy in the browser. Competes with the app's device-token poll; if the app already consumed the row, returns an error.

### listDeviceApprovalMaps(userId)
Maps the account may authorize, filtered with `canViewMap`.

### checkDeviceIp(ip)
In-process rate limit for unauthenticated device endpoints.