## prime-time-route.test.ts

**Purpose:** Unit tests for `GET /api/map/[mapId]/prime-time` (`src/app/api/map/[mapId]/prime-time/route.ts`).
**File:** `tests/unit/prime-time-route.test.ts`

### Covers
- A viewer without access to the map gets the guard's status and nothing is read.
- A viewer with access gets the map's activity, read as their own character.
