## danger-heat.test.ts

**Purpose:** Unit coverage for danger scoring and the camp rule.
**File:** `tests/unit/danger-heat.test.ts`

### Coverage
- `computeDangerHeat` — rises with gang size up to fifteen pilots, falls with age and ends with the window, ignores the number of kills, and takes each system's hottest gang; a fleet is hotter than a lone pilot at any age.
- `isPossibleCamp` — each edge of the rule: two kills, five minutes apart, the last within 30 minutes.
- `findPossibleCamps` — the largest camp of each system.
