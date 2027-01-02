## map-hunting.test.ts

**Purpose:** Integration coverage for `huntingOnMap` (`src/lib/map/hunting.ts`).
**File:** `tests/integration/map-hunting.test.ts`

The fixtures' hours lie tomorrow, so rows already in `ap_system_stats` cannot be newer.

### Coverage
- Visible k-space systems are scored by the newest hour only; highsec is travelled through but its kills do not count; hidden and J-space systems are left out.
- A map with only J-space gets an hour and no systems.
- Data over three hours old gives no scores, whether kept in process or read afresh.
- The gate graph is loaded once per new hour for all maps, and a newer hour is looked for at most once a minute.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
