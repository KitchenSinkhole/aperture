## heatField.ts

**Purpose:** Turns heat sources into nested, merging zone outlines for the map heatmaps.
**File:** `src/lib/map/heatField.ts`

---

### HEAT_LEVELS
The heat levels zones are outlined at, ascending, each in (0, 1).

---

### zoneColor(kind: HeatmapKind, level: number): string
The colour of a zone on that heatmap's ramp, with the lowest level of `HEAT_LEVELS` at the weak end and the highest at the strong end.

---

### zoneOpacity(kind: HeatmapKind, level: number, strength?: number): number
The fill opacity of the band between a level of `HEAT_LEVELS` and the next one up. It rises with each level, compounding the heatmap's `opacity` once per step. A band drawn in `zoneColor` at this opacity shows that level's own ramp colour. `strength` (default `DEFAULT_HEAT_STRENGTH`) applies the viewer's setting through `withStrength`.

---

### buildHeatZones(spots: HeatSpot[]): HeatZone[]
One zone per level of `HEAT_LEVELS` that the field reaches, coolest first. Each zone's path covers every area at or above its level, so hotter zones nest inside cooler ones. Returns `[]` for no spots.

- All spots feed one field: each reaches a rounded rectangle around its centre, fading with distance, so nearby zones bulge towards each other and fuse.
- Overlapping contributions add, but no point exceeds the heat of the hottest spot reaching it.
- The field is sampled on a grid that coarsens on very large areas.

**Parameters:**
- `spots` — heat sources in flow coordinates.

---

### Depends On
- `contours` (`d3-contour`)
- `DEFAULT_HEAT_STRENGTH`, `HEATMAPS`, `heatColor`, `withStrength` (`./heatmap`)
