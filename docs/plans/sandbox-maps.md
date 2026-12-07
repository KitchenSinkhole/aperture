# Sandbox (testing / training) maps

**Goal:** Let a user create a shared sandbox map, optionally pre-filled from a committed seed, whose data never leaves the app and which can be reset to its seed on demand.
**References:** `CLAUDE.md` (Mutation pathways, Lifecycle patterns, Types, Companion `.md`), `src/db/schema/ap/map.md`, `src/db/schema/ap/event_kind.md`, `src/app/(app)/actions/map.md`, `src/lib/map/transfer.md`, `src/lib/map/mutations/core.md`.

## Decisions (settled in design interview)

- **Audience:** testing and training share one feature.
- **Ownership / access:** a sandbox is an ordinary shared map. Visibility follows `map_type` and the existing `ap_access_grant` model. Creation is gated by `canCreateMap(characterId, type)`; no new auth path.
- **Marking:** `ap_map.is_sandbox boolean not null default false` plus nullable text `ap_map.sandbox_seed`. Null seed = blank map. `is_sandbox` is **fixed at creation**: no action or admin path may change it after the map exists (it marks an immutable kind of map; it is not a generic lifecycle `active` flag). `sandbox_seed` is **editable, but only through Reset**: Reset may switch the seed key (including to or from blank) as part of the same wipe-and-apply, so the stored key always matches the map's content.
- **Seeds:** `MapExportFile` JSON (`mapExportSchema`, `src/lib/map/transfer.ts`) committed to the repo and looked up by key. Authored by hand or by exporting a real map. Blank vs seeded is chosen at create time.
- **Seed rows are written directly, not through `importMapData`.** `importMapData` commits one `ap_map_event` per row, which would break "one mutation, one `ap_map_event`" for create and reset. A shared `writeSeedRows(tx, mapId, seed)` inserts the systems, connections and signatures inside the caller's transaction with no per-row events; the caller emits the single `map.create` or `map.reset` event in that same transaction. Seeded signatures take `expiresAt = now + SIGNATURE_DEFAULT_TTL_MS`, as import does.
- **Suppressed on sandboxes:** Discord webhooks (including for sandbox create / reset events), character location tracking (including the per-map tracking auto-seed and #300's auto-track), server-observed `systemNotification` nudges (zKillboard), and the connection-lifecycle jobs (EOL expiry, expired-connection deletion, auto-EOL). A sandbox connection therefore never ages or collapses on its own; the trainee sets EOL / mass by hand. This is intended behaviour. Every consumer calls one shared `isSandboxMap(mapId)` helper.
- **Not suppressed:** `mapPurge` (cleanup of soft-deleted maps) — see Notes.
- **Reset:** manual only, gated by `requireMapCapability(session, id, 'settings_manage')`, valid only on `is_sandbox` maps. One transaction: delete the map's content, store the chosen seed key (the current one unless the caller picked another, or blank), `writeSeedRows` if a seed is set, emit one `map.reset` event; clients refetch via `MapCanvas`'s existing `resync()`.
- **Wipe stopgaps (defence in depth, so the delete can only ever hit a live sandbox):**
  1. The wipe lives in one server-only function, `wipeSandboxContent(tx, mapId)`, whose first statement is `SELECT … FROM ap_map WHERE id = $1 AND is_sandbox AND deleted_at IS NULL FOR UPDATE`. No row → it throws before any delete. The guard is inside the function, not only in the action; the row lock also serialises concurrent resets.
  2. Every delete is scoped by that `map_id`; nothing deletes by seed key, name or a bare `ap_map_system` filter.
  3. The wipe, seed write and `map.reset` event share one transaction, so a failed seed write rolls the wipe back.
  4. The database enforces the flag: `CHECK (sandbox_seed IS NULL OR is_sandbox)` and a `BEFORE UPDATE` trigger on `ap_map` (with a `WHEN` clause so it fires only when `is_sandbox` changes) that rejects any change to `is_sandbox`, so no code path can flag a real map as a sandbox and then reset it. The CHECK also keeps a seed key off any non-sandbox row.
  5. Tests assert a normal map, a soft-deleted sandbox and a different sandbox are all untouched by a reset (Stage 4), and that no other module imports `wipeSandboxContent`.
- **Reset wipes (content):** the map's `ap_map_system` rows (the `ap_map_signature`, `ap_map_connection` and `ap_map_connection_log` rows cascade from them) and its `ap_map_note` rows. `ap_structure` is not map-scoped (it references `universe_system`), so Reset does not touch it. Hard delete, not `visible = false`, so the map returns to exactly the seed. **Reset keeps:** `ap_map` row and settings, `ap_access_grant`, `ap_map_share`, `ap_map_api_token`, `ap_role` rows, webhook config, `ap_map_character_tracking` / `ap_map_tracking_seed`, and all `ap_map_event` history.
- **UI (fits the existing surfaces):**
  - **Maps list (`/maps`):** a "Sandbox" badge on the card, with sandboxes sorted after real maps in the same grid.
  - **Admin console (`/admin/maps`):** a Sandbox marker in the table; the existing delete / restore / purge menu applies unchanged.
  - **Create:** a sandbox toggle plus starting-layout select in `CreateMapDialog`.
  - **Management:** per-map management lives in `MapSettingsDialog` tabs revealed by capability, so a new **Sandbox** tab (new `manage/MapSandboxPanel.tsx`) holds the starting-layout select and Reset. The General tab shows the sandbox flag read-only, like scope and visibility.
  - **Map view:** a slim banner states the data is fake and offers a button that opens the Sandbox tab. It sits beside the map, not in the `(app)` layout where the realtime degraded banner lives, so the two never compete.
- **Out of scope:** guided / interactive lessons, scheduled reset, time-advance controls, fake pilots, converting a map to or from sandbox.
## Open design questions (answer during the process)

1. **External access (owner decision):** may sandboxes have public share links and user-API tokens — a per-map `sandbox_allow_external` setting or a fixed rule? Stage 8 is blocked on it; nothing else depends on it.
2. **Who may Reset:** `settings_manage` (delegable to corp titles) or map management only (`canManageMap`: owner, corp Director, alliance executor-corp Director, admin), as `map_delete` is. Reset is as destructive as delete, and `map_delete` is management-only in `src/lib/auth/rights.md`, so a `settings_manage` gate would let a delegated title-holder wipe a map they could not delete. Recommended: `canManageMap`. Blocks Stage 4 (the action's guard) and Stage 9 (who sees the Sandbox tab); the Decisions text that says `settings_manage` stands only until this is answered.

## Cross-PR dependencies (open PRs at time of writing)

- **#300** (global per-character tracking) adds an "auto-track new maps" setting. It must skip `is_sandbox` maps; cover it in Stage 7 if #300 has merged, otherwise raise it on #300.
- **#297** (wormhole lifetime) adds the `autoEol` task and edits `scripts/seed-demo-map.ts`. Stage 7 must cover `autoEol` if it has merged; Stage 10 must rebase over its `seed-demo-map.ts` edits.
- **Migration number:** `0075` is claimed by #311, #300 and #297. Stage 1 takes the next free number on `dev` at execution time.
- **Hot files:** `MapCanvas.tsx`, `src/types/index.ts` and `MapSettingsDialog.tsx` are touched by many open PRs. Keep edits there to a one-line mount or import; put new code in new files.

## Stage 1 — Schema and event kind
**Mode:** Execute
**Status:** todo
**Goal:** `ap_map` carries `is_sandbox` (database-immutable) and `sandbox_seed`, and `map.reset` is a valid `ap_map_event.kind`.
**References:** `src/db/schema/ap/map.md`, `src/db/schema/ap/event_kind.md`, `src/db/migrations/` (latest journal entry; an existing trigger migration for house style)
**Touches:** `src/db/schema/ap/map.ts`, `src/db/schema/ap/map.md`, `src/db/migrations/<next>_sandbox_maps.sql` (adds the columns, the `sandbox_seed IS NULL OR is_sandbox` CHECK, a `BEFORE UPDATE … WHEN (OLD.is_sandbox IS DISTINCT FROM NEW.is_sandbox)` trigger that rejects the change, and the `ap_event_kind` row `map.reset`, category `map`), its `.rollback.sql`, `meta/<next>_snapshot.json`, `meta/_journal.json`, an integration test for the trigger and CHECK
**Done when:** migration applies and rolls back cleanly on a dev DB; the `map.reset` kind row exists after apply and is gone after rollback; an UPDATE of `is_sandbox` on an existing map is rejected, an UPDATE of `sandbox_seed` on a sandbox succeeds, and a seed on a non-sandbox row is rejected; `pnpm typecheck` passes; existing rows read `is_sandbox = false`.

## Stage 2 — Sandbox guard and seed row writer
**Mode:** Execute
**Status:** todo
**Goal:** One `isSandboxMap(mapId)` helper and one event-free `writeSeedRows`, with a seed registry that resolves a key to a validated `MapExportFile`.
**References:** `src/lib/map/transfer.md`, `src/lib/map/mutations/core.md`
**Touches:** `src/lib/map/sandbox/guard.ts`, `src/lib/map/sandbox/seeds.ts` (registry: key → parsed + validated JSON), `src/lib/map/sandbox/writeSeedRows.ts`, `src/lib/map/sandbox/seeds/test-fixture.json` (minimal seed used by tests), companions, `tests/unit/sandbox-seeds.test.ts`, `tests/integration/sandbox-write-seed.test.ts`
**Done when:** a unit test validates every registered seed against `mapExportSchema` and rejects an unknown key with a clear error; an integration test (which inserts its own `universe_system` fixture rows, as other integration tests do) writes the fixture seed into an empty map and finds the expected systems, connections and signatures with zero `ap_map_event` rows written by the writer; `isSandboxMap` is true only for flagged maps. Shared sandbox types used by more than one module are added to `src/types/index.ts` (with its companion) as a small, self-contained addition.

## Stage 3 — `map.reset` event kind plumbing
**Mode:** Execute
**Status:** todo
**Goal:** `map.reset` is a recognised event end to end: payload schema, reducer, client resync, audit and webhook formatting.
**References:** `src/lib/realtime/protocol.md`, `src/lib/map/applyEvent.md`, `src/components/map/MapCanvas.md`, `src/lib/webhooks/formatters.md`, `src/lib/map/mutations/core.md`
**Touches:** `src/lib/realtime/protocol.ts` (payload variant `{ kind: 'map.reset', eventId, id }`, the `MAP_EVENT_KINDS` array and its "seeded `ap_event_kind` values (migrations …)" doc comment, which lists the migration numbers that added kinds; **not** added to `AUDIT_ONLY_EVENT_KINDS`, because `bus.ts` drops audit-only kinds before fan-out and clients would never see the reset), `src/lib/map/applyEvent.ts` (explicit no-op case; the reducer is pure and cannot refetch), `src/components/map/MapCanvas.tsx` (one line in the realtime callback: call the existing `resync()` on `map.reset`), `src/lib/map/audit.ts`, `src/lib/webhooks/formatters.ts`, `src/lib/map/mutations/core.md` (the "12 `MapEventKind` discriminators" count), companions, tests
**Done when:** the payload schema accepts `map.reset`; `applyEvent` returns state untouched for it; a MapCanvas-level test shows `resync()` fires on a `map.reset` envelope; the audit kind list and webhook formatter switch handle it without a type error; existing tests still pass.

## Stage 4 — Reset action
**Mode:** Execute
**Status:** todo
**Open question:** who may Reset (Open design question 2) must be answered before this stage starts; it sets the action's guard.
**Goal:** `resetSandboxMapAction({ mapId, seed? })` wipes a sandbox's content, optionally switches its seed, re-applies it and emits exactly one `map.reset`, with every wipe stopgap in Decisions in place.
**References:** `src/app/(app)/actions/map.md`, `src/lib/map/mutations/core.md`
**Touches:** `src/app/(app)/actions/sandbox.ts` (new, so `map.ts` stays untouched), `src/lib/map/sandbox/wipeSandboxContent.ts` (server-only; imported only by the action), their companions, `tests/integration/sandbox-reset.test.ts`
**Done when:** the action refuses a non-sandbox map and a caller lacking `settings_manage`, and fails clearly on an unknown stored or requested seed key; an integration test shows a reset with a different seed stores the new key and applies that seed (and a reset to blank stores null), and shows the wipe scope in Decisions removed, the seed re-applied, the "keeps" list untouched, and exactly one new `ap_map_event` row (`map.reset`) written; tests show a normal map with data, a soft-deleted sandbox and a second sandbox are all untouched by a reset, a seed-write failure rolls the wipe back, and `wipeSandboxContent` throws before deleting when called with a non-sandbox id; a grep-style test fails if any other module imports `wipeSandboxContent`.

## Stage 5 — Create flow
**Mode:** Execute
**Status:** todo
**Goal:** The New map dialog can create a sandbox, blank or seeded, and the flag can never change afterwards.
**References:** `src/components/maps/CreateMapDialog.md`, `src/app/(app)/actions/map.md`
**Touches:** `src/components/maps/CreateMapDialog.tsx`, `src/app/(app)/actions/map.ts`, `src/lib/map/sandbox/seeds.ts` (list of `{ key, label }` for the select), companions, tests
**Done when:** `createMapAction` accepts `{ sandbox, seed }`, keeps the `canCreateMap` gate, rejects an unknown seed key, writes the map, seed rows and a single `map.create` event in one transaction; `updateMapSettingsAction` and the admin map actions reject `isSandbox` and `sandboxSeed` (tested; the seed changes only through Reset); a unit test covers the dialog's sandbox toggle and starting-layout select (default Blank).

## Stage 6 — Suppression: webhooks and server-observed nudges
**Mode:** Execute
**Status:** todo
**Goal:** No sandbox map posts to Discord or receives zKillboard `systemNotification` nudges.
**References:** `src/lib/webhooks/dispatcher.md`, `src/lib/map/mutations/core.md`, `src/lib/integrations/zkbFeed.ts` (companion if present)
**Touches:** `src/lib/map/mutations/core.ts` (`enqueueWebhookDispatch` returns early for a sandbox, so no dispatch job is queued for any event kind; fold the `is_sandbox` test into its existing `EXISTS … ap_map_webhook` query so it adds no extra round trip), `src/lib/webhooks/dispatcher.ts` (same check as a second guard for jobs already queued), `src/lib/integrations/zkbFeed.ts`, companions, tests
**Done when:** a test shows no `webhook-dispatch` job is enqueued and no send happens for any event kind (including sandbox `map.create` and `map.reset`) on a sandbox, with no change for a normal map; a zkb feed test shows no `systemNotification` for a sandbox system.

## Stage 7 — Suppression: tracking and lifecycle jobs
**Mode:** Execute
**Status:** todo
**Goal:** No character is tracked on a sandbox, and the lifecycle jobs never touch a sandbox's connections.
**References:** `src/lib/jobs/tasks/locationPoll.md`, `src/lib/jobs/tracking.md`, `src/lib/jobs/tasks/eolExpiry.md`, `src/lib/jobs/tasks/expiredConnections.md`
**Touches:** `src/lib/jobs/tracking.ts` (including the per-map tracking auto-seed path), `src/lib/jobs/tasks/locationPoll.ts`, `src/lib/jobs/tasks/eolExpiry.ts`, `src/lib/jobs/tasks/expiredConnections.ts` (plus `autoEol.ts` and #300's auto-track path if merged), companions, tests
**Done when:** tests show tracking cannot start on a sandbox and the poll's fan-out skips one; both lifecycle jobs leave a sandbox's connections untouched while still acting on a normal map; a sandbox gets no auto-seeded tracking rows.

## Stage 8 — External access policy
**Design pass:** blocked on the owner's decision (Open design question 1) (per-map setting vs. fixed allow / block for share links and user-API tokens). If a per-map setting is chosen it needs a `sandbox_allow_external` column (fold into Stage 1's migration if Stage 1 has not run), a dialog checkbox, a Map Settings control, and checks in `mapShares.ts`, `mapApi.ts` and `src/lib/userApi/authorize.ts`. If a fixed rule is chosen, it is checks only. Delete this marker once decided; a design pass writes to `docs/plans/` only.
**Status:** todo

## Stage 9 — UI: list, admin, settings tab, banner
**Mode:** Execute
**Status:** todo
**Open question:** who may Reset (Open design question 2) decides who sees the Sandbox tab; it must match the Stage 4 guard.
**Goal:** Sandboxes are unmistakable in the list, admin table and map view, and Reset lives in the map settings dialog like every other management action.
**References:** `src/app/(app)/maps/page.md`, `src/app/(admin)/admin/maps/page.md`, `src/components/dialogs/MapSettingsDialog.md`, `src/components/map/manage/MapBehaviorForm.md` (house style for a manage panel), `src/components/RealtimeStatusBanner.md`
**Touches:** `src/app/(app)/maps/page.tsx` (badge on the card, sandboxes sorted last in the page), `src/app/(admin)/admin/maps/page.tsx` (Sandbox marker), `src/lib/map/loadMap.ts` and `src/types/index.ts` (`MapViewData.map` gains `isSandbox` for the banner, as `apiEnabled` already does; `loadMapSettings` / `MapSettings` gain `isSandbox` and `sandboxSeed`; the user and admin list queries return `isSandbox`; the public-share loader is left alone, so spectators never see the flag), `src/components/dialogs/MapSettingsDialog.tsx` (read-only flag on General plus a one-line Sandbox tab entry; the tab body is a new file), a new `src/components/map/manage/MapSandboxPanel.tsx`, a new `src/components/map/SandboxBanner.tsx` mounted with a one-line addition in the map view, companions, tests
**Done when:** the maps list shows a "Sandbox" badge and sorts sandboxes after real maps; `/admin/maps` marks sandbox rows; the Sandbox tab shows only on sandbox maps and only to the viewer who holds the Reset capability, and its confirm includes a starting-layout select (current seed preselected, plus Blank) that calls the Stage 4 action; the banner renders only on sandbox maps and its button opens that tab.

## Stage 10 — Seed content and script port
**Mode:** Execute
**Status:** todo
**Goal:** Ship two seeds and make `seed-demo-map.ts` use the same data.
**References:** `src/lib/map/sandbox/seeds.ts`, `scripts/seed-demo-map.ts`
**Touches:** `src/lib/map/sandbox/seeds/demo-chain.json`, `src/lib/map/sandbox/seeds/<beginner-chain>.json`, `scripts/seed-demo-map.ts`, a `scripts/` check that every seed `systemId` exists in `universe_system`, tests
**Done when:** both seeds pass the Stage 2 schema validation test; the id-existence script passes against a bootstrapped SDE (`pnpm sde:bootstrap`); `scripts/seed-demo-map.ts` builds "Demo Chain" through `writeSeedRows` instead of inline inserts. If #297 has merged, rebase over its edits to that script first.

## Manual verification
_(worked by the user once, after the run — the plan is not complete until it passes)_
- **Stage 3** — Open a sandbox in two tabs; reset in one; the other refetches without a manual reload.
- **Stage 4** — After a reset, access grants, share links and map settings are intact and the map's event history still lists earlier events.
- **Stage 5** — Create a seeded sandbox and a blank one from the New map dialog; each opens with the right content and shows a single create event in the map's history.
- **Stage 6** — Trigger a webhook-eligible event on a sandbox; nothing reaches the Discord channel.
- **Stage 7** — Track a real character on a normal map and a sandbox; only the normal map shows movement. Mark a sandbox connection EOL; it stays after the normal expiry window.
- **Stage 9** — Banner reads clearly, Reset is hidden from a viewer without `settings_manage`, and the badge shows at the end of the maps list.

## Notes
_(appended by executing sessions — non-obvious findings only)_
- `mapPurge` is left running on sandboxes so soft-deleted sandboxes are still cleaned up after the 30-day grace. Suppressing it would leave deleted sandbox rows forever. Confirm with the owner; the interview answer was "all four" suppressed.
- CI has no ingested SDE: integration tests insert their own `universe_system` fixture rows. Seed `systemId` existence is therefore checked by a script against a bootstrapped SDE (Stage 10), not by a CI test.
