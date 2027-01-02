## activityGridRefresh.ts

**Purpose:** Keeps `universe_activity_grid` filled with zKillboard's weekly activity for every system and corporation in use, one slow request at a time.
**File:** `src/lib/jobs/tasks/activityGridRefresh.ts`

---

### activityGridRefresh: JobModule
`name: 'activity-grid-refresh'`, cron `apertureConfig.ACTIVITY_GRID_REFRESH_CRON` (every 5 minutes), queue `ZKB_QUEUE`, `maxAttempts: 1`. Handler wrapped in `withInstrumentation`.

**In use** means the visible systems on maps that are not deleted, and the owner corporations of structures in the wormhole systems among them (security `C…`). Structures count whatever their scope, so a stored corporation grid says nothing about who may know of it: readers resolve owners for their own viewer.

**Behaviour:**
- Deletes the rows that are not in use and were fetched more than `ACTIVITY_GRID_RETENTION_DAYS` ago.
- Takes up to `ACTIVITY_GRID_REFRESH_BATCH` entities in use: those never fetched first, in random order, then the oldest past `ACTIVITY_GRID_MAX_AGE_HOURS`.
- Asks for them one by one, `ACTIVITY_GRID_REQUEST_INTERVAL_MS` apart, and stores each answer at once. A null grid is an answer and is stored too.
- A rate limit ends the run as a success, with an `activity_grid.rate_limited` warning. Any other failed request leaves the entity's row as it was, logs `activity_grid.fetch_failed` and moves on. A database error fails the run.
- Ends early when the worker's `abortSignal` fires, so a shutdown does not wait for a whole batch.
- Returns `{ due, stored, failed, rateLimited, deleted }` as the instrumentation note.

### Depends on
- `weeklyActivity`, `ZkbRateLimitError` (`@/lib/integrations/zkb`), `@/db` (`universeActivityGrid`, `apMap`, `apMapSystem`, `apStructure`, `universeSystem`), `aperture.config`, `../queues`, `../withInstrumentation`.
