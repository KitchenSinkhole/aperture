## route-planner-waypoints.test.tsx

**Purpose:** Wiring tests for "Set path waypoints" in `src/components/sidebar/RoutePlannerModule.tsx`, with the route plan, waypoint client and active-character context mocked.
**File:** `tests/unit/route-planner-waypoints.test.tsx`

### Covers
- A chain entered straight from the source adds the source only for a character who is not in it.
- The path action is disabled until a plan has arrived.
