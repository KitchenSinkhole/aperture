## recent-map-kills.test.ts

**Purpose:** Integration coverage for `recentMapKills` and `latestMapKills` (`src/lib/map/recentKills.ts`).
**File:** `tests/integration/recent-map-kills.test.ts`

### Coverage
- Only kills from the last hour in the map's visible systems come back, newest first; hidden systems and systems on other maps are excluded.
- A busy system returns only its newest kills, up to the heat peak.
- Each visible system's newest kill within six hours wins; older ones are excluded.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
