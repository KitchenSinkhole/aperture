## heat-field.test.ts

**Purpose:** Unit tests for `buildHeatZones` in `src/lib/map/heatField.ts`.
**File:** `tests/unit/heat-field.test.ts`

### Covers
- Which levels are outlined, nesting and placement.
- Each site count reaching its own hottest level, and precision at a source's centre.
- Separate zones for distant sources; fusion and bridging for close ones.
- Mild neighbours not adding up to a hotter level, nor neighbours to the level their heat sits on.
- Coarse sampling outlining the same levels.
- Very large map extents.
