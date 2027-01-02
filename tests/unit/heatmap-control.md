## heatmap-control.test.tsx

**Purpose:** Tests for `HeatmapControl`, `useMapHeatmap` and `HeatZones`.
**File:** `tests/unit/heatmap-control.test.tsx`

### Covers
- The menu's choices, switching between heatmaps and their keys, and off, from the menu or the key's close button.
- The danger key: its titled list of camps with their gates, and nothing extra without camps or for another heatmap.
- The hunting key: its titled list of targets with exits and the time of the data, each empty state without the title, and its absence from other heatmaps.
- Ignoring an unrecognised stored choice.
- Persisting and restoring the choice, including when storage refuses writes.
- A click-through zone path per heat level reached.
- The map's bands cut out of one another at their own opacity, and the key's smooth colour line.
- The opacity slider's range from invisible to opaque, persisting, resetting, and ignoring an invalid stored value.
