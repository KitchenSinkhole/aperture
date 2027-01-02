## recent-map-kills.test.ts

**Purpose:** Integration coverage for `recentMapKills`, `latestMapKills`, `iskDestroyedOnMap` and `gangsOnMap` (`src/lib/map/recentKills.ts`).
**File:** `tests/integration/recent-map-kills.test.ts`

### Coverage
- Only kills from the last hour in the map's visible systems come back, newest first; hidden systems and systems on other maps are excluded.
- A busy system returns only its newest kills, up to the heat peak.
- Each visible system's newest kill within six hours wins; older ones are excluded.
- ISK destroyed sums only valued kills inside 24 hours; kills without a value, hidden systems and systems with no valued kill are left out.
- Gangs come from kills inside two hours in visible systems; those of the viewer's corporation or alliance are left out, and a viewer with neither on record sees all. A gang's kills near a stored stargate make a camp named by the system the gate leads to; a gate without a position is ignored.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
