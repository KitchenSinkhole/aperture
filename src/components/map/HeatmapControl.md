## HeatmapControl

**Purpose:** The map canvas's heatmap picker and legend.
**File:** `src/components/map/HeatmapControl.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| value | MapHeatmap | yes | The heatmap showing |
| onChange | (value: MapHeatmap) => void | yes | Called when another is picked |

### Renders
A "Heatmap" button opening a single-choice menu: the heatmaps under "Scanning", "Sites" and "Activity" headings, each with a dot in its colour, then "Off" below a separator; the active choice carries a checkmark. Under a further separator is an "Opacity" slider from invisible to opaque with its percentage, plus "Reset opacity" whenever it differs from the default. While a heatmap is on, a fixed-width key floats on the map below the button, with no panel behind it: its name and a close button, then a stepped scale, then its low and high labels under the scale's ends. The scale has one step per heat level, in the same colour and opacity as that band on the map.

### Behaviour & Interactions
- One heatmap shows at a time.
- Picking an option closes the menu.
- The key's close button turns the heatmap off.
- Opacity applies to every heatmap and to the key's scale, and is remembered (`useHeatmapStrength`). Changing or resetting it leaves the menu open; the left and right arrow keys adjust it while its row is highlighted.
- Pressing either button never drags or pans the canvas, and the rest of the key lets pointer events through to the map.

### Depends On
- `Menu`, `MenuGroup`, `MenuGroupLabel`, `MenuRadioGroup`, `MenuRadioItem`, `MenuSeparator` (`@/components/ui/menu`)
- `DEFAULT_HEAT_STRENGTH`, `HEATMAPS`, `heatColor` (`@/lib/map/heatmap`)
- `useHeatmapStrength` (`./useMapHeatmap`), `MenuItem` (`@/components/ui/menu`)
- `HEAT_LEVELS`, `zoneColor`, `zoneOpacity` (`@/lib/map/heatField`)
