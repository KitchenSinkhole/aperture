## autoEol.ts

**Purpose:** Cron task that marks a never-EOL'd wormhole `eol_stage = 'eol'`, `eol_source = 'auto'` once it nears its type's catalogued lifetime, on maps that opt in via `ap_map.auto_eol_connections`.
**File:** `src/lib/jobs/tasks/autoEol.ts`

No `server-only` anywhere in its import graph: it runs in the bare-tsx worker.

---

### autoEol: JobModule
- `name`: `'auto-eol'`
- `cron`: `'*/5 * * * *'` (every 5 minutes).
- `run`: `withInstrumentation('auto-eol', markAutoEol)`.

### markAutoEol(): { scanned, marked, failed, unresolvedAttribute? }
Resolves the lifetime attribute via `readLifetimeAttributeId`. When it is missing, marks nothing and returns `unresolvedAttribute: 'wormholeMaxStableTime'` in the notes.

Otherwise selects up to `JOB_DELETE_BATCH_SIZE` connections, oldest first, that are:
- on a map with `auto_eol_connections = true` and `deleted_at IS NULL`;
- `scope = 'wh'`, `eol_stage = 'none'`, `eol_source IS NULL` (never staged, or a human EOL undone before the hole was due; any other clear reads `observed`), `confirmed_at IS NOT NULL` (not dormant);
- due an estimate per `autoEolDueSql` (past `created_at + nominal lifetime − WORMHOLE_EOL_NOMINAL_MS`).

Each candidate gets its own `commitMapEvent({ kind: 'connection.update', characterId: null })`. Inside it a conditional `UPDATE` (still `eol_stage = 'none'`, `eol_source IS NULL`, `confirmed_at IS NOT NULL`) sets `('eol', 'auto')` and `eol_at = now()`; a row that no longer qualifies (a scout wrote it since the select) rolls back and counts as `failed`. The payload carries `eolStage: 'eol'`, `eolAt`, `eolSource: 'auto'` and the endpoint `source`/`target` `ap_map_system` ids; `audit.prev` records the replaced `none` stage.

Counts land in `ap_job_run.notes`.

### Notes
- `eol_at` is the mark time, not the estimated EOL entry time, so an estimate's countdown runs the full `eol` stage from when it appears, however late the map opted in or the sig was typed.
- `eolExpiry` never reaps an estimate. A pilot's confirm restamps it `observed` with a fresh `eol_at`, which starts the reap clock.
- `updated_at` is not touched: it feeds the death snapshot's `lastAliveAt`, and an estimate is not a sighting.
- The audit log files the event under automation and describes it as an estimate; the webhook dispatcher never posts it (`isEolEstimateEvent`).

### Depends On
- `autoEolDueSql`, `readLifetimeAttributeId` (`src/lib/map/autoEolDue.ts`) — when a hole is due an estimate.
- `commitMapEvent` (`src/lib/map/mutations/core.ts`).
- `apertureConfig.WORMHOLE_EOL_NOMINAL_MS`, `apertureConfig.JOB_DELETE_BATCH_SIZE`.
