## primeTimeHeat.ts

**Purpose:** Pure scoring of weekly activity grids for the prime time heatmap.
**File:** `src/lib/map/primeTimeHeat.ts`

Kill counts are compressed by a logarithm, then smoothed over the hours before and after, with Saturday 23:00 next to Sunday 00:00. One big fight therefore weighs less than a few kills at the same hour on most weekdays.

---

### hasEnoughKills(grid: ActivityGrid): boolean
Whether a grid can show a habit: at least 30 kills, where one hour of the week counts for at most 5. A single fight of a few hours never qualifies, however many died in it.

---

### weeklyHeat(grid: ActivityGrid): number[]
Heat in [0, 1] for each hour of the week, in `gridIndex` order. An hour blends its own smoothed value with the all-week average for that time of day, which carries most of the weight. 1 is the grid's own busiest hour, so heat compares hours of one grid, not two grids. All zeros for a grid without kills. Does not check `hasEnoughKills`.

---

### computePrimeTimeHeat(systems: MapSystemNode[], activity: MapSystemActivity[], weekday: number, hour: number): Map<string, number>
`weeklyHeat` at one hour of the week, per `ap_map_system.id`. Only `ready` rows give heat. Systems with no kills around that time of day are absent too, so a missing entry does not tell quiet from unknown; the row's `status` does.

**Parameters:**
- `systems` — the map's systems; rows match on EVE solar-system id.
- `activity` — the usual week of each system.
- `weekday` — 0 to 6, Sunday first.
- `hour` — 0 to 23, EVE time.

---

### busiestHours(grid: ActivityGrid): { from: number; to: number }
The four hours in a row with the most activity on an average day of the week, as EVE hours of the day. `to` is the hour they end at, so it is below `from` when they span midnight.
