## huntingHeat.ts

**Purpose:** Pure scoring for the hunting grounds heatmap, and the targets its key names.
**File:** `src/lib/map/huntingHeat.ts`

---

### HUNTING_HEAT_PEAK
The hunting score at which heat is strongest, about the 90th percentile of real scores.

---

### computeHuntingHeat(systems: MapSystemNode[], hunting: MapSystemHunting[]): Map<string, number>
Heat in (0, 1] per `ap_map_system.id`, rising with the square root of the system's score up to `HUNTING_HEAT_PEAK`. Systems that score 0 or are missing from `hunting` are absent.

**Parameters:**
- `systems` — the map's systems; rows match on EVE solar-system id.
- `hunting` — the hunting around each k-space system.

---

### HUNTING_PICKS
How many targets are picked for a whole map (three).

---

### pickHuntingTargets(systems: MapSystemNode[], hunting: MapSystemHunting[]): HuntingPick[]
The map's best `HUNTING_PICKS` targets, highest target `score` first. A target near several exits is listed once, at the nearest. Rows for systems that are not in `systems` are ignored. An exit is named by its alias, or its own name without one.
