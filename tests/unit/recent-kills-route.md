## recent-kills-route.test.ts

**Purpose:** Unit tests for `GET /api/map/[mapId]/recent-kills` (`src/app/api/map/[mapId]/recent-kills/route.ts`).
**File:** `tests/unit/recent-kills-route.test.ts`

### Covers
- A viewer without access to the map gets the guard's status and no kills are read.
- The default view reads the last hour; `view=latest` reads each system's newest kill; `view=value` answers with each system's ISK destroyed; `view=gangs` answers with the gangs for the viewing character.
- An unknown view is rejected.
