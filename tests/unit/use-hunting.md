## use-hunting.test.tsx

**Purpose:** Tests `useHunting` (`src/components/map/useHunting.ts`) against a stubbed `fetch`.
**File:** `tests/unit/use-hunting.test.tsx`

### Covers

- Fetching only while enabled, and forgetting the answer once disabled.
- Refetching every minute, keeping the last answer when a fetch fails.
- Refetching when a system joins the map, but not when systems are reordered.
