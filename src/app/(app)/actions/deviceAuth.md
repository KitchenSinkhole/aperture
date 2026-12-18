## deviceAuth.ts

**Purpose:** Server Actions for the `/device` approval page.
**File:** `src/app/(app)/actions/deviceAuth.ts`

### getDeviceApprovalState(userCode)
Loads a pending session and the maps the signed-in account may authorize.

### submitDeviceApproval(input)
Calls `decideDeviceAuthorization` with the session character as audit actor. On approval returns linked map count and names only; tokens are not included.

### revealDeviceApprovalTokens(userCode)
Calls `revealDeviceMintedTokens` for the signed-in user after approval, for manual copy (single-use, races the app's poll).