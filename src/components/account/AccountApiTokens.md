## AccountApiTokens

**Purpose:** Account Settings' linked apps and API tokens: device-linked clients grouped with revoke-all, manual map-settings tokens listed separately, plus the account's block.
**File:** `src/components/account/AccountApiTokens.tsx`

### Renders
Sections per linked-app client (display name, per-map token rows, **Revoke all**) and a separate list for manual tokens, with status, last use and per-token revoke.

### Behaviour & Interactions
- Loads `getAccountApiTokens()` on mount and again after revokes. **Revoke all** opens a confirmation dialog before `revokeMapApiTokensForClient`.
- Lists tokens on maps the account can no longer view, maps whose API is off and soft-deleted maps.

### Emits / Calls
- `getAccountApiTokens`, `revokeMapApiTokensForClient` (`src/app/(app)/actions/mapApi.ts`); per-token revoke via `UserApiRevokeButton`.

### Depends On
- `UserApiBlockBanner`, `UserApiRevokeButton`, `describeUserApiTokenStatus`, `formatUserApiDate` (`@/components/userApi/UserApiTokenParts`).
- `AccountApiState` (`@/types`).

### Local State
- `state: AccountApiState | null`, `error` — the state request.
