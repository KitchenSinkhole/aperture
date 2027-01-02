## hunting-route.test.ts

**Purpose:** Unit tests for `GET /api/map/[mapId]/hunting` (`src/app/api/map/[mapId]/hunting/route.ts`).
**File:** `tests/unit/hunting-route.test.ts`

### Covers
- A viewer without access to the map gets the guard's status and nothing is read.
- A viewer with access gets the map's hunting.
