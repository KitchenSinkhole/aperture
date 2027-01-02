## map-prime-time.test.ts

**Purpose:** Integration coverage for `primeTimeOnMap` (`src/lib/map/primeTime.ts`).
**File:** `tests/integration/map-prime-time.test.ts`

### Coverage
- Two structure owners in a J-space system are summed, each once; without a usable owner grid, and in k-space, the system's own grid is used; hidden systems are left out.
- Too few kills are told from a grid not fetched yet, the system's or an owner's.
- Owners of structures outside the viewer's scope change nothing in the answer, while an admin's answer does count them.
- A guest on the map gets the systems' own grids only.

### Running
Requires containerised Postgres with migrations applied and `RUN_DB_TESTS=1`.
