## dangerHeat.ts

**Purpose:** Pure scoring for the danger heatmap, and the rule for what looks like a camp.
**File:** `src/lib/map/dangerHeat.ts`

---

### DANGER_PEAK_PILOTS
The number of pilots at which a fresh gang's heat is strongest.

---

### gangHeat(pilots: number, ageMs: number): number
Heat in (0, 1] for a gang of `pilots` whose last kill is `ageMs` old. Rises with the logarithm of the gang's size up to `DANGER_PEAK_PILOTS`, and falls evenly with age to half of that at the end of `GANG_WINDOW_MS`. A negative age counts as fresh. The number of kills plays no part. A gang of `DANGER_PEAK_PILOTS` or more is hotter at any age in the window than a fresh lone pilot.

---

### computeDangerHeat(systems: MapSystemNode[], gangs: MapGang[], nowMs: number): Map<string, number>
`gangHeat` of the hottest gang in each system's solar system, per `ap_map_system.id`. Gangs in one system never add up. Systems with no gang whose last kill is within `GANG_WINDOW_MS` of `nowMs` are absent.

**Parameters:**
- `systems` — the map's systems; gangs match on EVE solar-system id.
- `gangs` — the gangs about.
- `nowMs` — the end of the window.

---

### CAMP_MIN_SPAN_MS / CAMP_MAX_AGE_MS
How far apart a gang's first and last kill must be to look like a camp (five minutes), and how long after the last one it still does (30 minutes).

---

### isPossibleCamp(gang: MapGang, nowMs: number): boolean
Whether the gang has at least two kills, its first and last at least `CAMP_MIN_SPAN_MS` apart, and its last no more than `CAMP_MAX_AGE_MS` before `nowMs`. A long fight meets the same rule.

---

### findPossibleCamps(systems: MapSystemNode[], gangs: MapGang[], nowMs: number): Map<string, number>
Pilots in each system's possible camp, per `ap_map_system.id`. With several in one system, the one with the most pilots. Systems without one are absent.
