## tracking.ts

**Purpose:** Lifecycle seam for the location-poll. `startTrackingCharacter` opts a character in (inserts the join row + enqueues the first poll); `stopTrackingCharacter` opts them out (deletes the row; the next handler tick exits cleanly); `stopTrackingEverywhere` / `listCharacterTracking` / `setAutoTrackNewMaps` are the account-level clear, read and setting.
**File:** `src/lib/jobs/tracking.ts`

---

### startTrackingCharacter({ mapId, characterId }): StartTrackingResult
1. Probe `ap_map` for the map's existence and `deleted_at IS NULL`. Returns `{ ok: false, error: 'map-missing' | 'map-soft-deleted' }` on either failure.
2. `INSERT … ON CONFLICT DO NOTHING` into `ap_map_character_tracking`. Result tells us whether the row already existed (`alreadyTracked: true`).
3. `SELECT graphile_worker.add_job('location-poll', …, job_key_mode => 'preserve_run_at')` — if a poll is already scheduled for this character (e.g. from a prior `start` on a different map), keep its existing run-at; if no job exists, this inserts a new one at `run_at = now()`.

Returns `{ ok: true, alreadyTracked }`.

### stopTrackingCharacter({ mapId, characterId }): { removed }
`DELETE` the tracking row; when a row was actually removed, `broadcastCharacterLogout(mapId, [characterId])` so that map's live rosters drop the pilot. The broadcast is what keeps a live viewer agreeing with a fresh page load — `loadMapPresence` joins off the tracking row, and once the row is gone no `characterUpdate` is ever emitted on that map to correct a stale entry. Does NOT cancel the in-flight poll job — the handler checks tracking-row count on entry and exits with `{ stopped: 'no-tracking' }` on the tick after the last row goes away. Avoiding an external cancel keeps the lifecycle race-free.

### listCharacterTracking(characterId): Promise<CharacterTracking>
`CharacterTracking` is defined in `@/types`. Where a character is tracked, for an account-level view: `{ maps: { mapId, name }[], otherCount }`. `maps` holds only **live** maps the character itself can view (`canViewMap(characterId, mapId)`), ordered by name; every other tracking row (soft-deleted map, or one the character can't view) is counted in `otherCount` and never named, so a leftover row can't leak another map's name. A kicked/banned character fails `canViewMap`, so all its rows are counted.

### stopTrackingEverywhere(characterId): Promise<{ removedMapIds }>
Clear all of a character's tracking. Sets `ap_character.auto_track_new_maps = false` **first**, then deletes every tracking row, soft-deleted maps included (so restoring a map doesn't bring tracking back), each through `stopTrackingCharacter`, so every cleared map gets its `characterLogout`. Writing the setting first means a seed that starts afterwards sees the opt-out and adds nothing; a seed that read the setting just before the write can still insert a row, and calling this again clears it. No job cancel: the location-poll exits with `{ stopped: 'no-tracking' }` on its next tick. Returns the map ids a row was removed from.

### setAutoTrackNewMaps(characterId, enabled): Promise<void>
Writes `ap_character.auto_track_new_maps`. Affects only maps opened, or access gained, afterwards: no existing map's selection changes.

### pruneTrackingForLostAccess(characterId): Promise<{ prunedMapIds }>
Drop a character's tracking on every **live** map they can no longer view, and broadcast a `characterLogout` on each so live rosters forget them. Called from the `character-cleanup` affiliation sweep after a pilot's corp/alliance change is detected and `syncCharacterAuthz` has refreshed the cached affiliation: for each tracked map, `canViewMap(characterId, mapId)` is re-evaluated; a `false` result deletes the `(map, character)` row and fires `broadcastCharacterLogout`. Maps the pilot can still view (own private maps, a corp they stayed in) are untouched. The location-poll self-exits on its next tick once no tracking rows remain. Returns the pruned map ids.

### snapshotSeededMapAccess(characterId): Promise<Set<bigint>>
The live maps the character's account has auto-seeded (an `ap_map_tracking_seed` marker exists) that the character can view right now, judged by `canViewMap` against the cached affiliation and grants. Taken before an affiliation refresh and passed to `seedTrackingForGainedAccess` as `viewableBefore`. Returns an empty set for an unknown character.

### seedTrackingForGainedAccess(characterId, viewableBefore): Promise<{ seededMapIds }>
Mirror of `pruneTrackingForLostAccess`. When a character **gains** access (re-joins a corp, moves into a new corp/alliance with map access, or is added as an alt onto an account that has already auto-seeded maps), each gained map is treated as a new map: a tracking row is added on every **live** map where the character's account already has an `ap_map_tracking_seed` marker (the account opted that map into auto-tracking on first open), the map is **not** in `viewableBefore`, the character has no tracking row yet for that map (SQL anti-join), and `canViewMap(characterId, mapId)` is true. `viewableBefore` is the caller's `snapshotSeededMapAccess` taken before the access change, or an empty set for a character that has just joined the account. A map the character could already view is never a candidate, so a per-map untick, a map the account opened while the character was opted out, and "Stop tracking everywhere" all hold for as long as the character keeps access. A gained map follows only `auto_track_new_maps`, whatever was selected on it before access was lost. Each newly-tracked map enqueues the poll (`preserve_run_at`). No explicit broadcast — the location-poll's next tick re-adds the pilot to live rosters, symmetric with `seedTrackingForMap`/`startTrackingCharacter`. A non-`active` character (kicked/banned), or one whose `ap_character.auto_track_new_maps` is false, is skipped and nothing is added. Idempotent. Called from the sign-in JWT callback (`src/lib/auth.ts`, immediate re-track on re-login / add-alt, snapshot before and seed after its `syncCharacterAuthz`) and the `character-cleanup` affiliation sweep (re-track on corp re-join without a fresh login, bounded by the cron tick). Access gained without an affiliation or account change (a global admin grant) is detected only when a login's own `syncCharacterAuthz` applies it; the periodic authz resync applies it without a snapshot. Returns the map ids a row was added on.

Gating on the seed marker keeps it account-centric: a re-joining/new character is auto-tracked only on maps the account already auto-tracks, never on maps the account has never opened (those seed when the account next opens them, via `seedTrackingForMap`).

### seedTrackingForMap({ mapId, userId }): Promise<void>
The per-map default: the first time an account opens a map, auto-track all its **active** characters whose `auto_track_new_maps` is true. In one transaction: `INSERT … ON CONFLICT DO NOTHING` the `ap_map_tracking_seed` marker; if it was freshly inserted, select the account's `status='active'`, `auto_track_new_maps = true` characters, upsert a `(mapId, characterId)` row per character, and enqueue each poll with `preserve_run_at`. If the marker already existed, returns without touching the join table — so a deliberately-empty per-map selection survives and is never re-seeded. The marker gate makes the auto-add fire exactly once per `(map, account)`. The marker is written even when every character has opted out, so turning the setting back on later never makes this function track a character on a map the account has already opened (`seedTrackingForGainedAccess` adds it only on maps it later gains access to). Caller guarantees the map is viewable/live (realtime-subscribe seam, downstream of `canViewMap`).

### Notes
- **`graphile_worker.add_job` via raw SQL.** No `WorkerUtils` instance held by this module; tracking enable/disable is rare enough that the per-call overhead is irrelevant. Keeps the module dependency-light so it can be imported from Server Actions, API routes, admin tools, etc.
- **`preserve_run_at` semantics in graphile-worker:** if a row with the given `job_key` exists, all attributes EXCEPT `run_at` are updated; if no row exists, this acts as a normal insert. Exactly the semantic we want for "start tracking shouldn't ever bump the clock of an already-running poll".
- **Authz:** any character with access to a non-soft-deleted map can opt themselves in. Access is *revoked* the other way by `pruneTrackingForLostAccess` (`canViewMap` re-check + `characterLogout`).

### Depends On
- `@/lib/auth/rights` (`canViewMap`) — the view-access checks in `pruneTrackingForLostAccess`, `snapshotSeededMapAccess`, `seedTrackingForGainedAccess` and `listCharacterTracking`.
- `@/lib/realtime/characterLogout` (`broadcastCharacterLogout`) — roster eviction on stop, stop-everywhere and prune.
- `@/lib/log/logger` (`getLogger('job')`) — the start-tracking info line.
