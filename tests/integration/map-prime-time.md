## map-prime-time.test.ts

**Purpose:** Integration coverage for `primeTimeOnMap` (`src/lib/map/primeTime.ts`).
**File:** `tests/integration/map-prime-time.test.ts`

### Coverage
- A J-space and a k-space system each answer with their own grid; hidden systems are left out.
- Too few kills, and no grid at zKillboard, are told from a grid not fetched yet.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
