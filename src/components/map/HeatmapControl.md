## HeatmapControl

**Purpose:** The map canvas's heatmap picker and legend.
**File:** `src/components/map/HeatmapControl.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| value | MapHeatmap | yes | The heatmap showing |
| onChange | (value: MapHeatmap) => void | yes | Called when another is picked |
| systems | MapSystemNode[] | yes | The map's systems, which name the camps in the danger key and the exits in the hunting key, and bound the prime time key's count |
| danger | MapDanger | yes | The gangs about and the time to weigh them against |
| hunting | MapHunting \| null | yes | The hunting around the map's k-space systems; null until loaded |
| primeTime | MapSystemActivity[] \| null | yes | The usual week of each system; null until loaded |
| primeTimeChoice | PrimeTimeChoice | yes | The hour of the week prime time shows, and its setter |

### Renders
A "Heatmap" button opening a single-choice menu: the heatmaps under "Scanning", "Sites", "Activity" and "PvP" headings, each with a dot in its colour, then "Off" below a separator; the active choice carries a checkmark. Under a further separator is an "Opacity" slider from invisible to opaque with its percentage, plus "Reset opacity" whenever it differs from the default. While a heatmap is on, a fixed-width key floats on the map below the button, on a soft translucent backing that keeps it readable over systems: its name and a close button, then a thin line shading smoothly along the heatmap's colour ramp, then its low and high labels under the line's ends.

With `danger`, the key also lists up to five camps under the title "Possible camps", each with its system, its number of pilots and its gate, named by the system the gate leads to. A system's camps are listed one by one. Without any, nothing is added, the title included.

With `hunting`, the key also lists up to three targets for the whole map under the title "Best targets", each with its NPC kills and its jumps from the nearest exit ("On this map" for a system that is itself on the map), then the EVE time of the data. In place of the title and list it says when there are no NPC kills in lowsec or nullsec nearby, no k-space system on the map, no recent data, or no answer yet.

With `primeTime`, the key also holds a `PrimeTimePicker` and a reminder that quiet does not mean safe. When any of the map's systems lack data (too few kills, or not fetched yet), it says how many, and that an unshaded system can be unknown rather than quiet, in stronger text than its other notes.

### Behaviour & Interactions
- One heatmap shows at a time.
- Picking an option closes the menu.
- The key's close button turns the heatmap off.
- Opacity applies to every heatmap's zones, not to the key, and is remembered (`useHeatmapStrength`). Changing or resetting it leaves the menu open; the left and right arrow keys adjust it while its row is highlighted.
- A list's visible title is also its name for screen readers, which hear it once.
- Pressing either button never drags or pans the canvas, and apart from `PrimeTimePicker` the rest of the key, backing included, lets pointer events through to the map.

### Depends On
- `Menu`, `MenuGroup`, `MenuGroupLabel`, `MenuRadioGroup`, `MenuRadioItem`, `MenuSeparator` (`@/components/ui/menu`)
- `DEFAULT_HEAT_STRENGTH`, `HEATMAPS`, `heatColor` (`@/lib/map/heatmap`)
- `pickCamps` (`@/lib/map/dangerHeat`), `pickHuntingTargets` (`@/lib/map/huntingHeat`)
- `PrimeTimePicker` (`./PrimeTimePicker`)
- `useHeatmapStrength` (`./useMapHeatmap`), `MenuItem` (`@/components/ui/menu`)
