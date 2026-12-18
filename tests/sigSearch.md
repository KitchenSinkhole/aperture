## sigSearch.test.ts

**Purpose:** Unit tests for the pure signature-search helpers in `src/lib/map/sigSearch.ts`.
**File:** `tests/sigSearch.test.ts`

No DB. Builds systems, signatures and connections in memory.

### Covers
- **`buildSigSearchResults` filters:** name (case-insensitive, partial, trimmed; null names never match), group key, activity over the effective value with overrides, `maxAgeHours` (inclusive boundary; `0` drops every aged sig), security classes (any listed class; a null security is excluded), the anomaly and signature class toggles (an unknown-class sig always shows), and all filters combined with AND. Sigs whose system is not in the list are dropped; empty input gives an empty result.
- **`buildSigSearchResults` sorting:** by age, system name (alias first, falling back to name) and sig id, in both directions.
- **`computeInChainSystemIds`:** the Home plus every system reachable over wormholes in either direction, a wormhole route counting even alongside a stargate link; just the Home with no connections; `null` without a Home or when the Home is not among the systems.
- **`inChain` filter:** ticked drops sigs outside the chain, unticked shows all, and ticked with no chain shows all.
