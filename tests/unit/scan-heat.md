## scan-heat.test.ts

**Purpose:** Unit tests for `computeScanHeat` (`src/lib/map/scanHeat.ts`) and the helpers in `src/lib/map/heatmap.ts`.
**File:** `tests/unit/scan-heat.test.ts`

### Covers
- Empty systems: J-space (by name or statics) at full heat, known space cold.
- Unscanned heat rising to the cap; staleness starting past the threshold, ramping to a ceiling, aged by the newest signature; the two adding.
- Unparseable timestamps.
- Spot placement from node position and size, and which nodes get spots.
- The colour ramp's ends and clamping.
