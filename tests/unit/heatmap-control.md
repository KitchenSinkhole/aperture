## heatmap-control.test.tsx

**Purpose:** Tests for `HeatmapControl`, `useMapHeatmap` and `HeatZones`.
**File:** `tests/unit/heatmap-control.test.tsx`

### Covers
- The menu's choices, switching between heatmaps and their keys, and off, from the menu or the key's close button.
- Ignoring an unrecognised stored choice.
- Persisting and restoring the choice, including when storage refuses writes.
- A click-through zone path per heat level reached.
- The key's steps and the map's bands share colour strength.
- The opacity slider's range from invisible to opaque, persisting, resetting, and ignoring an invalid stored value.
