## mintErrors.ts

**Purpose:** Maps `mintMapApiTokenInTx` refusal messages to user API mutation outcomes.
**File:** `src/lib/userApi/mintErrors.ts`

---

### userApiMintErrorOutcome(message: string): UserApiMutationOutcome | null
Returns a structured refusal for known mint/policy strings (`api_disabled`, `insufficient_scope`, `access_lost`, `account_blocked`, token-cap messages); otherwise `null`.