## rotate.ts

**Purpose:** Silent bearer-token renewal for linked apps via `POST /api/v1/token/rotate`.
**File:** `src/lib/userApi/rotate.ts`

---

### serveUserApiTokenRotate(record): Promise\<UserApiMutationOutcome\>
Locks the old row, mints a successor with the same label, scopes and client, revokes the old token, and records `rotated_from_token_id`. At most one rotation per token per hour.