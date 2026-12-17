## deviceMintBundle.ts

**Purpose:** Serialises and parses the multi-map token payload returned from device authorization (bundle v1), with a fallback for legacy single-token plaintext.
**File:** `src/lib/userApi/deviceMintBundle.ts`

---

### DeviceMintBundleEntry
One minted map token in a device flow: `tokenId`, `mapId`, `mapName`, raw `token`, `scopes`, `expiresAt`.

### DeviceMintBundleV1
`{ v: 1, tokens: DeviceMintBundleEntry[] }` — the JSON shape encrypted into `ap_user_api_device.mint_payload`.

---

### encodeDeviceMintBundle(entries: DeviceMintBundleEntry[]): string
JSON-encodes a v1 bundle for storage in the device session's mint payload.

### parseDeviceMintPayload(plaintext: string): { kind: 'bundle'; bundle: DeviceMintBundleV1 } | { kind: 'legacy'; token: string }
Parses mint payload after decryption: JSON starting with `{` and `v === 1` is a bundle; anything else is treated as one legacy bare bearer token string.

### Depends On
- `@/types` (`ApiScope`).

### Consumed by
- `src/lib/userApi/device.ts` (`POST /api/v1/device/token` poll success path).