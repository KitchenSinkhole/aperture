## route-chain-waypoints.test.ts

**Purpose:** Unit tests for `routeChainWaypoints` in `src/lib/map/routeSegments.ts`.
**File:** `tests/unit/route-chain-waypoints.test.ts`

### Covers
- Chains: J-space, direct known-space holes, EVE-Scout transits, and several chains in order.
- Jumpbridges: they end a chain and add no waypoint of their own.
- Origin: a known-space origin entry only for a pilot elsewhere, a J-space origin never.
- Degenerate routes: pure gate, unreachable and origin-only.
