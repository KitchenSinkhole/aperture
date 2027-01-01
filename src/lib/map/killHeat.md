## killHeat.ts

**Purpose:** Pure scoring for the kill heatmaps.
**File:** `src/lib/map/killHeat.ts`

---

### KILL_HEAT_WINDOW_MS
How far back a kill counts: one hour.

---

### KILL_HEAT_PEAK
The kill count at which kill heat is strongest.

---

### computeKillHeat(systems: MapSystemNode[], kills: RecentMapKill[], nowMs: number): Map<string, number>
Heat in (0, 1] per `ap_map_system.id`. One kill in the window gives the weakest heat (high enough to show around the system's card), rising evenly to 1 at `KILL_HEAT_PEAK` and staying there. Kills older than the window at `nowMs` are ignored; systems with none are absent.

**Parameters:**
- `systems` — the map's systems; kills match on EVE solar-system id.
- `kills` — recent kills.
- `nowMs` — the end of the window.

---

### LATEST_KILL_WINDOW_MS
How far back a system's newest kill shows: six hours.

---

### latestKillHeat(ageMs: number): number
Heat in (0, 1] for a kill of that age. 1 up to a minute old (negative ages included), then a squared logarithmic back-off that drops quickly at first and slowly later, reaching its weakest at the end of the window.

---

### computeLatestKillHeat(systems: MapSystemNode[], kills: RecentMapKill[], nowMs: number): Map<string, number>
`latestKillHeat` per `ap_map_system.id`, from the newest kill in the system's solar system. Older kills add nothing. Systems with no kill within `LATEST_KILL_WINDOW_MS` of `nowMs` are absent.


---

### ISK_HEAT_WINDOW_MS
How far back destroyed ISK counts: 24 hours.

---

### computeIskHeat(systems: MapSystemNode[], destroyed: MapSystemIskDestroyed[]): Map<string, number>
Heat in (0, 1] per `ap_map_system.id` from the ISK destroyed in the system's solar system. Logarithmic: weakest at 10M ISK or less, 1 at 10B or more. Systems with no ISK destroyed are absent. Takes every row as given; the window is applied where the rows are read.
