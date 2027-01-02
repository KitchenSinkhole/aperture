## activity_grid.ts

**Purpose:** The `universe_activity_grid` table, a cache of zKillboard's weekly activity grids for systems and corporations.
**File:** `src/db/schema/universe/activity_grid.ts`

---

### activityGridEntity
`pgEnum('activity_grid_entity', ['system', 'corporation'])` — what a row describes (migration 0082).

---

### universeActivityGrid
`pgTable('universe_activity_grid', …)` (migration 0082), primary key `(entity_type, entity_id)`:
- `entity_type` — `activity_grid_entity`, not null.
- `entity_id` — `bigint`, not null. The EVE system or corporation id. No FK, since it names one or the other.
- `hours` — `integer[]`, nullable. Kills per hour of the EVE week, in the order of `gridIndex` (`src/lib/map/activityGrid.ts`). A CHECK holds it to 168 entries. Null means zKillboard was asked and has no grid.
- `fetched_at` — `timestamptz`, default `now()`. When zKillboard was last asked, whatever the answer.

Filled and pruned by the `activity-grid-refresh` job (`src/lib/jobs/tasks/activityGridRefresh.ts`).
