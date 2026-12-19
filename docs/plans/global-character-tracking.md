# Global Per-Character Tracking Controls

**Goal:** Give each character two account-level tracking controls in the Characters panel, usable off-map: a "Track on new maps" setting that both auto-seed paths respect, and a "Stop tracking everywhere" action that clears all of a character's tracking (issue #299, also covering #98).

**References:** CLAUDE.md (Database, Mutation pathways, Background jobs, companion rules), issues #299 and #98, `src/lib/jobs/tracking.md`, `src/db/schema/ap/map_tracking_seed.md`, `src/db/schema/ap/map_character_tracking.md`, `src/db/schema/ap/character.md`.

**Not this:** per-map tracking keeps working as it does today. There is no master switch that overrides the per-map selection: #98 is covered by an action that clears tracking, not by a stored override.

---

## Design

Everything in this section is settled. Stages implement it; they do not reopen it.

### Decisions taken from the issue

- The setting is a column on `ap_character`, so it follows the character when `persistLogin` re-homes it onto another account. `persistLogin`'s upsert `set` lists only identity and token columns, so it never touches the setting. Stage 1 adds a test for this and changes no code.
- Confirming "Stop tracking everywhere" also turns "Track on new maps" off for that character. Without that, "everywhere" would only cover maps that already exist.
- #98 becomes one "Stop tracking all characters everywhere" action at the top of the panel: the per-character action applied to every character on the account, behind one dialog. #98 closes along with #299.

### Decisions taken in this design (veto before Stage 1 if any is wrong)

- **Column:** `ap_character.auto_track_new_maps boolean NOT NULL DEFAULT true` (TS `autoTrackNewMaps`). Existing characters keep today's behaviour.
- **`seedTrackingForMap`:** still writes the `ap_map_tracking_seed` marker on first open, but seeds only active characters whose `auto_track_new_maps` is true. The marker is written even when every character has opted out, so turning the setting back on never tracks a character on maps the account had already opened. It only affects maps opened after that.
- **`seedTrackingForGainedAccess`:** returns `{ seededMapIds: [] }` straight away when the character's `auto_track_new_maps` is false. When the setting is true, nothing changes, including the documented re-login trade-off. With the setting off, a character the user deselected stays deselected across re-login and corp changes, which is the per-character opt-out that trade-off says isn't supported today. Stage 1 updates that paragraph in `tracking.md`.
- **Stop everywhere order:** set the column to false first, then delete every tracking row through `stopTrackingCharacter`, so each map gets its `characterLogout` broadcast. A seed that starts after the column is written sees false and seeds nothing. There is no new job-cancel path: the location poll exits by itself once the last row is gone. A seed that read the setting before the write and then inserts a row after the delete is a race of a few milliseconds that we accept; pressing the button again clears it.
- **Which rows get deleted:** all of them, including rows on soft-deleted maps, so restoring a map doesn't bring tracking back. **Which maps the dialog names:** only live maps the tracked character can view (`canViewMap(characterId, mapId)`). Rows on any other maps are still deleted, and the dialog may say how many there are, but never names those maps.
- **Mutation pathway:** Server Actions in `src/app/(app)/actions/character.ts`. These are rare account-setting changes, not high-frequency map edits. The actions stay thin: the logic lives in `src/lib/jobs/tracking.ts`, where the integration tests can reach it without a session.
- **No audit event.** Tracking toggles don't write `ap_map_event` today, and this feature doesn't either.
- **Panel layout:**
  - Each character row gets a trailing overflow menu (`Menu` from `src/components/ui/menu.tsx`). It holds a `MenuCheckboxItem` for "Track on new maps" and a "Stop tracking everywhere…" item, which is disabled when the character is tracked on no map.
  - A muted sub-line under the name shows the state off-map: how many maps the character is tracked on, plus a short note when "Track on new maps" is off.
  - On a map, the per-map checkbox stays on the row. The row's `<label>` is narrowed so that clicking the menu trigger doesn't toggle that checkbox.
  - Kicked and banned characters get the menu too, so leftover rows can be cleared.
  - "Stop tracking all characters everywhere…" sits above the roster and is disabled when no character is tracked anywhere.
  - Off-map, the description no longer says "Open a map to choose…". The new copy says that per-map choices are made on a map and that these controls apply everywhere. No em-dashes in the UI copy.

---

## Stage 1 — Setting column and seed gating
**Mode:** Execute
**Status:** done — eb4f216b
**Goal:** Add `ap_character.auto_track_new_maps` and make both auto-seed paths respect it.
**References:** `src/db/schema/ap/character.md`, `src/lib/jobs/tracking.md`, `src/lib/auth/persistLogin.md`
**Touches:** `src/db/schema/ap/character.ts` (+ `.md`), `src/db/migrations/0075_*.sql` + `.rollback.sql` (via `drizzle-kit generate`; write the rollback by hand), `src/lib/jobs/tracking.ts` (+ `.md`), `tests/integration/jobs/tracking-seed.test.ts`, `tests/integration/add-character-rehome.test.ts`
**Done when:** the migration applies to the dev DB, and under `RUN_DB_TESTS` these pass:
- `seedTrackingForMap` skips an opted-out character but still writes the marker.
- `seedTrackingForGainedAccess` adds nothing for an opted-out character.
- An opted-in character behaves as before.
- A re-homed character keeps `auto_track_new_maps = false`.

The `character.md` paragraph about tracking describes the new column in present tense.

## Stage 2 — Account tracking read path and stop-everywhere
**Mode:** Execute
**Status:** done — 659c4a62
**Goal:** Expose the account's per-character tracking state, the setting toggle and the stop-everywhere action as Server Actions, backed by tested lib functions.
**References:** `src/lib/jobs/tracking.md`, `src/app/(app)/actions/character.md`, `src/lib/auth/rights.md`
**Touches:** `src/lib/jobs/tracking.ts` (+ `.md`), `src/app/(app)/actions/character.ts` (+ `.md`), `tests/integration/jobs/tracking-toggle.test.ts`
**Contract:**
- **Lib, read:** given a character, list the live maps it is tracked on that it can view (id and name), plus a count of its other tracking rows.
- **Lib, stop everywhere:** given a character, apply the order from the Design section. Return the map ids it removed.
- **Read action:** for every character on the session's account, return `autoTrackNewMaps` and the tracked map list. One call serves the panel's sub-lines and both dialogs.
- **Setting action:** set `autoTrackNewMaps` for one character, with an ownership check.
- **Stop action:** stop tracking everywhere for a list of character ids. Check ownership of every id; if any id isn't on the account, reject the whole call and change nothing. One id covers the per-character button, all of the account's ids cover the #98 button.

Character ids are strings on the wire, as in the existing actions.
**Done when:** under `RUN_DB_TESTS` these pass:
- Stop everywhere deletes every row for the character, soft-deleted maps included.
- It broadcasts `characterLogout` on each live map it cleared.
- It sets `auto_track_new_maps = false`.
- A `locationPoll.run` tick afterwards exits with `{ stopped: 'no-tracking' }`.
- The read function leaves out maps the character can't view and soft-deleted maps.

`pnpm typecheck` passes.

## Stage 3 — Characters panel controls and confirmation dialog
**Mode:** Execute
**Status:** done — cd815327
**Goal:** Build the panel layout from the Design section, with one confirmation dialog that both stop buttons use.
**References:** `src/components/chrome/CharacterPanel.md`, `src/components/ui/menu.md`, `src/components/ui/dialog.md`, `src/app/(app)/actions/character.md`
**Touches:** `src/components/chrome/CharacterPanel.tsx` (+ `.md`), `src/components/chrome/StopTrackingDialog.tsx` (+ `.md`, new)
**Behaviour:**
- When the Sheet opens, the panel fetches `getAccountTrackingAction`, on and off map. On a map it also fetches the per-map tracking it fetches today (`getMapTrackingAction`).
- Toggling "Track on new maps" calls `setAutoTrackNewMapsAction`; it updates optimistically and reverts with a toast on failure.
- The dialog lists each affected character with the names of the maps it is tracked on (`maps`), plus a count for `otherMapCount` when non-zero. A character counts as "tracked somewhere" (enables its stop item and the all-characters button) when `maps.length + otherMapCount > 0`. A kicked or banned character fails `canViewMap`, so its leftover rows only ever appear in `otherMapCount`.
- Both stop buttons call `stopTrackingEverywhereAction` (one id, or every id from the read); its `removed` count is the toast's result.
- Confirming calls the stop action and shows a toast with the result. The panel then re-fetches both reads, so on a map the per-map checkboxes clear as well.
**Done when:** `pnpm lint`, `pnpm typecheck` and `pnpm build` pass (ci-verifier agent).

## Manual verification
_(worked by the user once, after the run; the plan is not complete until it passes)_
- **Stage 1**: Turn "Track on new maps" off for an alt, then open a map the account has never opened. Only the opted-in characters are tracked. Log the alt in again: it doesn't come back on maps where it was unticked.
- **Stage 3**: On `/maps` (off-map), the panel shows each character's sub-line and menu, and no "Open a map…" text. On a map, the per-map checkbox and the menu work independently, and clicking the menu doesn't toggle the checkbox.
- **Stage 3**: "Stop tracking everywhere…" lists the character's maps by name. After confirming, the pilot drops off a second tab's map roster without a refresh, "Track on new maps" shows unchecked, and the button turns disabled.
- **Stage 3**: "Stop tracking all characters everywhere…" lists every tracked character with its maps, clears them all, and is disabled when nothing is tracked.

## Notes
_(appended by executing sessions; non-obvious findings only)_
- **Stage 1:** `pnpm typecheck` can fail locally on `.next/dev/types/validator.ts` referencing a `route-shortcut` route that doesn't exist on this branch. That is a stale generated file left by another branch's `next dev`, since `tsconfig.json` includes `.next/dev/types/**`. It has nothing to do with this plan: delete `.next/dev` or run `next dev` once to regenerate it before treating a typecheck failure as real.
- **Stage 1:** `seedTrackingForGainedAccess` needs a map the character can actually view, and the unowned `track-seed` map in `tracking-seed.test.ts` is admin-only. The test file therefore also creates a corp map (`track-seed-corp`) whose owner corp matches the test characters' `corporation_id`. Stage 2's read-path tests need a viewable map for the same reason.
- **Stage 2:** `assertCharacterOwnership` (`src/lib/session.ts`) rejects any non-`active` character, so the new setting and stop actions use their own `user_id`-only ownership check; reusing it would make the kicked/banned menu items fail. `tracking-toggle.test.ts` calls `locationPoll.run`, which writes shared `location-poll` `ap_job_run` rows, so the file now takes the location-poll suite lock like the `location-poll*` files.
- **Review (PR #300):** the access-gain seed ran on every login and treated any seeded map without a tracking row as gained, so it undid per-map unticks and "Stop tracking everywhere". It now seeds only maps outside a `snapshotSeededMapAccess` taken before the affiliation refresh (an empty snapshot for a character new to the account), and a gained map follows `auto_track_new_maps` alone, as a new map would. Rejected: an opt-in timestamp compared against the seed marker's `seeded_at` (it judged a map by when the account first opened it, so an opted-back-in character lost re-tracking on every older map), and a per-(map, character) deselection table (a schema change the snapshot makes unnecessary). Only affiliation and account changes are detected; there is no per-character map grant, so the one other access path is a global admin grant, which this seed sees only when a login's own sync is what applies it (the six-hourly authz resync applies it without a snapshot).
