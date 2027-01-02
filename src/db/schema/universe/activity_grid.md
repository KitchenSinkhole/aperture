## activity_grid.ts

**Purpose:** The `universe_activity_grid` table, a cache of zKillboard's weekly activity grids for solar systems.
**File:** `src/db/schema/universe/activity_grid.ts`

---

### universeActivityGrid
`pgTable('universe_activity_grid', …)` (migrations 0082 and 0084):
- `system_id` — `integer`, primary key, FK to `universe_system.id` (`ON DELETE CASCADE`).
- `hours` — `integer[]`, nullable. Kills per hour of the EVE week, in the order of `gridIndex` (`src/lib/map/activityGrid.ts`). A CHECK holds it to 168 entries. Null means zKillboard was asked and has no grid.
- `fetched_at` — `timestamptz`, default `now()`. When zKillboard was last asked, whatever the answer.

Filled and pruned by the `activity-grid-refresh` job (`src/lib/jobs/tasks/activityGridRefresh.ts`).
