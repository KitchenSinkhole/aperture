## character.ts

**Purpose:** Server Actions for the multi-character account: per-map and account-level location tracking controls, link another character via OAuth, and sign out. (There is no active-character *switching* — login lands on the account main and stays there.)
**File:** `src/app/(app)/actions/character.ts`

---

### setCharacterTrackingAction(characterId: string, mapId: string, enabled: boolean): Promise<TrackingResult>
The Characters-panel per-map checkbox. Validates character ownership (`assertCharacterOwnership`) and that the acting user can `canViewMap(sessionCharacter, mapId)`. Ensures the `ap_map_tracking_seed` marker exists for `(map, account)` (so deselecting the last character leaves an empty selection the next `subscribe` won't re-seed), then `startTrackingCharacter` (enable) / `stopTrackingCharacter` (disable) for that single map. Returns `{ ok: true }` or `{ ok: false, error }`. No `revalidatePath` — the panel drives its own state and re-fetches via `getMapTrackingAction`.

### getMapTrackingAction(mapId: string): Promise<MapTracking>
Read path for the panel: returns `{ mapName, trackedIds }` — the map's display name and the string ids of the **account's** characters tracked on `mapId` (joined through `ap_character.user_id`). Returns `{ mapName: null, trackedIds: [] }` for a malformed id or a map the acting user can't view.

### getAccountTrackingAction(): Promise<AccountCharacterTracking[]>
Account-level read for the panel's sub-lines and stop dialogs: one entry per character on the session's account, any status (kicked/banned included, so their leftover rows stay clearable), ordered by character id. Characters are read in parallel. Each carries `autoTrackNewMaps` and `listCharacterTracking`'s result: the live maps that character can view, by id and name, plus `otherMapCount` for rows on maps it can't name.

### setAutoTrackNewMapsAction(characterId: string, enabled: boolean): Promise<TrackingResult>
Sets one character's "Track on new maps" through `setAutoTrackNewMaps` (which stamps the opt-in time when turning it on). Rejects a non-boolean `enabled`. Ownership check is `user_id` only, any status. Touches no tracking rows.

### stopTrackingEverywhereAction(characterIds: string[]): Promise<StopEverywhereResult>
Runs `stopTrackingEverywhere` for each listed character (setting off, every tracking row cleared, `characterLogout` per map). Ids are de-duplicated; ownership is all-or-nothing: if any id is malformed or not on the session's account (any status accepted), the call changes nothing and returns `{ ok: false, error }`. One id serves the per-character action, all of the account's ids serve "stop tracking all characters". Characters are stopped one at a time outside a transaction: if one fails, the earlier ones stay stopped and the call returns `{ ok: false, error }` with the count already cleared. Returns `{ ok: true, removed }`, the total tracking rows removed.

### addCharacterAction(): Promise<void>
`requireSession()` → `setLinkCookie(userId)` → `signIn('eve', { redirectTo: '/maps' })`. The signed cookie makes the jwt callback link the newly-authed character onto the current account. Redirects (never returns normally).

### signOutAction(): Promise<void>
`signOut({ redirectTo: '/' })`.

---

### TrackingResult (type)
`{ ok: true } | { ok: false; error: string }`.

### MapTracking (type)
`{ mapName: string | null; trackedIds: string[] }`.

### StopEverywhereResult (type)
`{ ok: true; removed: number } | { ok: false; error: string }`.

### Notes
- `'use server'` module — all exports are Server Actions.
