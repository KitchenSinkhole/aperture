## ActivityWeek

**Purpose:** Shows when a system is usually active, hour by hour over the EVE week.
**File:** `src/components/sidebar/ActivityWeek.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| activity | MapSystemActivity \| null | yes | The system's usual week; null while there is no answer for it yet |

### Renders
A "Usual week" section. With a `ready` row: a compact grid of seven weekdays (Sunday first) by 24 hours in one hue, stronger where the system is usually busier; the four usually busiest hours ("Usually busiest 18:00 to 22:00 EVE"); and a line saying that these are kills in this system over about the last 90 days. In place of all that, one line says when there is not enough data because of too few kills (and that this does not mean safe), when the week has not been fetched yet, or that it is loading.

### Behaviour & Interactions
- The current hour of the EVE week is outlined and follows the clock, whatever hour the Prime time heatmap shows.
- Shading is relative to the grid's own busiest hour, so two systems' grids do not compare.
- Screen readers get the grid as one image, described by its peak hour and by how the current hour usually compares to it.
- The grid shrinks and grows with the panel.

### Depends On
- `useEveHour` (`@/components/map/usePrimeTime`)
- `WEEKDAYS`, `gridIndex` (`@/lib/map/activityGrid`), `busiestHours`, `weeklyHeat` (`@/lib/map/primeTimeHeat`), `heatColor` (`@/lib/map/heatmap`)
