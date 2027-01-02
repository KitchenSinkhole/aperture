## prime-time-heat.test.ts

**Purpose:** Unit coverage for the pure prime time scoring (`src/lib/map/primeTimeHeat.ts`).
**File:** `tests/unit/prime-time-heat.test.ts`

### Coverage

- `weeklyHeat` — a modest count on five weekdays outranks one burst of 13 kills; smoothing wraps around the end of the week in both directions; heat is relative to the grid's own peak; quiet hours of a busy grid stay low; a grid without kills gives zeros.
- `hasEnoughKills` — the minimum, and that one large fight does not meet it.
- `computePrimeTimeHeat` — heat at a given weekday and hour; none for systems with too few kills, not fetched yet, or not on the map.
- `busiestHours` — the busiest four hours, across and up to midnight, and unmoved by one large fight.
