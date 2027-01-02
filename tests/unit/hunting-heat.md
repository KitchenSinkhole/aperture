## hunting-heat.test.ts

**Purpose:** Unit coverage for hunting grounds heat and the targets its key names.
**File:** `tests/unit/hunting-heat.test.ts`

### Coverage

- `computeHuntingHeat` — rises with the score up to the peak, shows faintly at the bottom, and leaves out systems with nothing to hunt or no data.
- `pickHuntingTargets` — the best three of the whole map by score; a target near two exits listed once, at its nearer exit, in either order; exits not on the map ignored.
