## mutationHelpers.ts

**Purpose:** Shared helpers for authenticated `/api/v1/*` write handlers — main character resolution, `via` attribution, path ids, and folding mutation `ActionResult`s into the user API envelope.
**File:** `src/lib/userApi/mutationHelpers.ts`

---

### userApiMainCharacter(record: UserApiTokenRecord)
Returns the account main's id, or `403 access_lost` when the main is unset.

### userApiVia(record: UserApiTokenRecord)
The optional `via.client` bag for `commitMapEvent`, from the token's device client id.

### userApiNotFound(): UserApiMutationOutcome
A `404` with code `not_found`.

### userApiPathId(ctx, key): Promise<bigint | null>
Parses one numeric dynamic-route segment.

### userApiActionResult(result: ActionResult<unknown>): UserApiMutationOutcome
Maps `{ ok: true, data }` to success; mutation errors whose message matches a not-found hint to `404 not_found`; other failures to `400 invalid_request` with the helper message.