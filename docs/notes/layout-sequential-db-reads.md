# Layouts make their per-request DB reads one at a time

Found while reviewing PR #311 (optional Zarzakh routing). Not fixed in that PR. **This note assumes #311 has merged to `dev`.** It describes the code as of `dev` at `489c6ce2` with #311 applied. Line numbers are against `489c6ce2`, so after the merge they are off by one or two.

## What happens

Both authenticated layouts `await` each session getter in turn, so every page load in the app pays one DB round trip after another before anything renders.

**`src/app/(app)/layout.tsx:26-34`**, on every page under `(app)`:

| # | Call | Reads |
|---|---|---|
| 1 | `requireSession()` | `ap_character` (status of the active character) |
| 2 | `getActiveCharacter()` | `ap_character` (full row, same row as #1) |
| 3 | `getAccountCharacters(userId)` | `ap_character` by `user_id` |
| 4 | `getMainCharacterId(userId)` | `ap_user` |
| 5 | `getConnectionTravelAnimation(userId)` | `ap_user` |
| 6 | `getRouteAllowZarzakh(userId)` (#311) | `ap_user` |
| 7 | `getSignatureIndicatorAccountSettings(userId)` | `ap_instance` + `ap_user`, run in parallel inside the getter |
| 8 | `getSoundPrefs(userId)` | `ap_user` |
| 9 | `getSdeStatus()` | `ap_sde_state` |

That is 9 sequential steps and 10 queries.

**`src/app/(admin)/admin/layout.tsx:20-28`** is the same list without `getSdeStatus`, plus `isAdmin(session)` (via `loadActor`, another `ap_character` read) between #1 and #2.

## Why it's worth fixing

- **Serial latency.** Only #1 has to come first, because it redirects before anything else runs. #2 is a redirect gate too, but it can run alongside the rest. Everything else can go in one `Promise.all`.
- **`ap_user` is read 5 times for one row** in the layout: #4, #5, #6, #7, #8. Each getter selects one or two columns from `ap_user` with the same `where id = userId`.
- **`ap_character` is read twice for one row**: #1 and #2. The admin layout reads it a third time through `isAdmin`.
- **The map page reads the same things again.** `src/app/(app)/map/[[...slug]]/page.tsx:69` runs `getAccountCharacters`, `getMainCharacterId` and `getConnectionTravelAnimation` again inside its own `Promise.all`. None of those are wrapped in React `cache()`, so on `/map` they run twice per request. `getSoundPrefs` is the only session getter wrapped in `cache()` (`src/lib/session.ts:119`). It shows how layout and page can share one read.
- **The map page also reads `ap_user` through `loadRouteConfig`** (`src/lib/map/routeConfig.ts`), plus `getMapLayout` and `getSignatureIndicatorPrefs`. With #311, `loadRouteConfig` also selects `route_allow_zarzakh`, so on `/map` that flag is read twice: by layout getter #6 and by `loadRouteConfig`. In total, one `/map` request reads the same `ap_user` row about 10 times.
- **`route-plan` endpoint.** `src/app/api/map/[mapId]/route-plan/route.ts` calls `getRouteAllowZarzakh` on each POST. That is one indexed read per request and fine on its own, but it is a caller to update if the getter changes shape.

## Fix options (for the planning session to choose)

1. **Minimal:** keep `requireSession()` first, then `Promise.all` everything else in both layouts. Small diff, removes the serial latency, but the number of queries stays the same.
2. **Wrap the per-user getters in `cache()`**, like `getSoundPrefs`. This removes the duplicate reads between layout and map page. Combine with option 1. It does not remove the Zarzakh double read, because `loadRouteConfig` selects the column itself rather than calling the getter.
3. **One `ap_user` read for the account prefs.** Add a cached getter (e.g. `getAccountPrefs(userId)`) that selects every pref column in one query, and have the existing getters read from it, or replace them. `loadRouteConfig` should take its `ap_user` fields (route prefs and `allowZarzakh`) from the same getter. Its `ap_route_destination` query stays separate. This changes the `session.ts` and `routeConfig.ts` interfaces, so their companion `.md` files and every caller need updating. Watch for the `getSignatureIndicatorPrefs` / `getSignatureIndicatorAccountSettings` pair, which select the same three columns and differ only in how they resolve them.

Options 1 and 2 are mechanical. Option 3 is the real reduction. It touches `session.ts`, `routeConfig.ts`, both layouts, the map page and the `route-plan` endpoint, so it is probably two stages: the shared getter first, then moving callers onto it.

Nothing here affects correctness. It is per-request latency and DB load only.
