## activity-grid-refresh.test.ts

**Purpose:** Integration coverage for the `activity-grid-refresh` job (`src/lib/jobs/tasks/activityGridRefresh.ts`) against real Postgres, with `fetch` stubbed.
**File:** `tests/integration/jobs/activity-grid-refresh.test.ts`

### Coverage
- Only entities in use are asked for: not hidden systems, systems on deleted maps, or the structure owners there and in k-space. A missing grid is stored and not asked for again.
- Never fetched entities come before stale ones, the oldest of those first, and fresh ones are skipped.
- A run stops at the cap and pauses between requests; the next run takes the rest.
- A rate limit ends the run and keeps what was stored before it.
- An HTTP error and an error body each skip their entity, whose row stays as it was.
- Cleanup deletes old rows not in use and spares the ones in use, including by entity type.
- A run ends early when the worker's abort signal fires.

### Notes
- The job looks at every map in the database. Entities of other maps are marked fresh for the length of the suite, and the cache rows that are not the suite's own are put back at the end.
- `node:timers/promises` is mocked, so the pauses are counted and not waited for.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
