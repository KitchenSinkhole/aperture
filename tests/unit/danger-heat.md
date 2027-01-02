## danger-heat.test.ts

**Purpose:** Unit coverage for danger scoring and the camps it names.
**File:** `tests/unit/danger-heat.test.ts`

### Coverage
- `computeDangerHeat` — rises with gang size up to fifteen pilots, falls with age and ends with the window, and takes each system's hottest gang; a fleet is hotter than a lone pilot at any age.
- `findPossibleCamps`, `pickCamps` — a camp stands until 30 minutes after the last kill on its gate.
- `findPossibleCamps` — the largest camp of each system, by the pilots at the gate.
- `pickCamps` — every camp of a system listed, in order, with the system's alias; systems not on the map left out; no more than five.
