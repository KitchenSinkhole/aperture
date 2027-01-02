## activity-grid.test.ts

**Purpose:** Integration coverage for the `universe_activity_grid` table (`src/db/schema/universe/activity_grid.ts`).
**File:** `tests/integration/activity-grid.test.ts`

### Coverage
- A stored grid and its fetch time read back unchanged.
- A row without a grid is stored with null `hours`.
- A system and a corporation with the same id are separate rows.
- A grid that is not 168 hours long is refused.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
