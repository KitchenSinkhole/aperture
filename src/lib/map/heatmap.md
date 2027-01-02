## heatmap.ts

**Purpose:** Pure geometry, colour and keys shared by the map heatmaps.
**File:** `src/lib/map/heatmap.ts`

---

### heatSpots(nodes, heat: Map<string, number>): HeatSpot[]
One spot at the centre of every `system` node whose id is in `heat`. Uses the node's measured size, falling back to the standard node footprint before it is measured. Other node types are ignored.

**Parameters:**
- `nodes` — canvas nodes (`id`, `type`, `position`, `measured`).
- `heat` — heat per node id.

---

### solarSystemsKey(systems: { systemId: number }[]): string
A string that differs only when the set of solar systems does, whatever their order.

---

### HEATMAPS
Per `HeatmapKind`: its `label`, the legend's `lowLabel` / `highLabel`, its colour `ramp` and the `opacity` step between one zone band and the next. `scanNeed` runs amber to red, `gas` violet to purple, `ore` grey to brown, `kills` pink to red, `latestKills` dim blue to bright cyan, `iskDestroyed` dark green to bright lime, `danger` gold to cream, `hunting` pale mint to deep teal, `primeTime` dark indigo to violet.

---

### DEFAULT_HEAT_STRENGTH
The opacity setting at which heatmaps draw at their own `opacity`: the midpoint of the 0 to 1 range.

---

### withStrength(opacity: number, strength: number): number
`opacity` under the viewer's setting: 0 at strength 0, unchanged at `DEFAULT_HEAT_STRENGTH`, 1 at strength 1, linear between. Strength outside 0 to 1 is clamped.

---

### heatColor(kind: HeatmapKind, heat: number): string
Opaque CSS colour on that heatmap's ramp, from weakest at 0 to strongest at 1. Values outside that range are clamped.
