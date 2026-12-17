## signaturesWrite.ts

**Purpose:** Serve handlers for single-signature create, update, and delete on `/api/v1/signatures*`.
**File:** `src/lib/userApi/signaturesWrite.ts`

Uses `createSignature` / `updateSignature` / `deleteSignature`, the account main as `characterId`, optional `via.client`, and invalidates the `signatures` projection cache after each success.