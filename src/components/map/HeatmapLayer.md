## HeatmapLayer

**Purpose:** Draws map heatmaps as merging translucent zones on the canvas.
**File:** `src/components/map/HeatmapLayer.tsx`

### HeatZones

| Prop | Type | Required | Description |
|---|---|---|---|
| kind | HeatmapKind | yes | Which heatmap's colours to draw in |
| spots | HeatSpot[] | yes | Heat sources (flow coordinates) and strengths |
| strength | number | no | Opacity setting, 0 to 1; defaults to `DEFAULT_HEAT_STRENGTH` |
| coarse | boolean | no | Sample the field coarsely; defaults to `false` |

### HeatmapLayer

| Prop | Type | Required | Description |
|---|---|---|---|
| kind | HeatmapKind | yes | The heatmap to draw |
| mapId | string | yes | The map (used by the kill heatmaps) |
| systems | MapSystemNode[] | yes | The map's systems |
| signatures | MapSignature[] | yes | The map's signatures |
| thresholdMinutes | number | yes | The viewer's effective stale threshold (used by `scanNeed`) |

### Renders
Very translucent bands with thin outlines around systems with heat, like a contour map. Each band shows its own level's colour from the heatmap's ramp, growing more opaque towards hotter areas. Zones of nearby systems bulge together and fuse.

### Behaviour & Interactions
- Zones sit beneath edges and nodes, pan and zoom with the map, and never take pointer events.
- Zones are recomputed only when a source's position or heat differs, at deferred priority. Moving a system without heat costs no recompute.
- `HeatmapLayer` reshapes with live node positions, including mid-drag, and re-evaluates staleness and kill age once a minute while mounted.
- While a system with heat is being dragged, `HeatmapLayer` samples the field coarsely, and redraws it at full detail on drop.
- Kill data is fetched only while `kills`, `latestKills` or `iskDestroyed` is showing, which requires a `RealtimeProvider`.
- The zones are hidden from assistive technology.
- `HeatmapLayer` follows the viewer's opacity setting (`useHeatmapStrength`) live.

### Depends On
- `useRecentKills` (`./useRecentKills`), `computeKillHeat`, `computeLatestKillHeat`, `computeIskHeat` (`@/lib/map/killHeat`)
- `computeScanHeat` (`@/lib/map/scanHeat`), `computeSiteHeat` (`@/lib/map/siteHeat`)
- `buildHeatZones`, `zoneColor`, `zoneOpacity` (`@/lib/map/heatField`)
- `heatSpots`, `HEATMAPS`, `DEFAULT_HEAT_STRENGTH`, `withStrength` (`@/lib/map/heatmap`)
- `useHeatmapStrength` (`./useMapHeatmap`)
- `ViewportPortal`, `useNodes` (`@xyflow/react`) — `HeatmapLayer` must be a child of `<ReactFlow>`

### Local State
- `nowMs` — the clock staleness and kill age are measured against
