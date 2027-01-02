## use-prime-time.test.tsx

**Purpose:** Tests `usePrimeTime` and `usePrimeTimeChoice` (`src/components/map/usePrimeTime.ts`) against a stubbed `fetch` and clock.
**File:** `tests/unit/use-prime-time.test.tsx`

### Covers

- Fetching only while enabled, and forgetting the answer once disabled.
- Refetching every five minutes, keeping the last answer when a fetch fails.
- Refetching when a system joins the map, but not when systems are reordered.
- "Now" moving on with the hour and into the next day.
- A chosen time, the current hour included, staying put until sent back to "Now".
- Starting at "Now" again after the heatmap was off.
