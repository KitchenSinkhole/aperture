## dangerHeat.ts

**Purpose:** Pure scoring for the danger heatmap, and the choice of camps it names.
**File:** `src/lib/map/dangerHeat.ts`

---

### DANGER_PEAK_PILOTS
The number of pilots at which a fresh gang's heat is strongest.

---

### gangHeat(pilots: number, ageMs: number): number
Heat in (0, 1] for a gang of `pilots` whose last kill is `ageMs` old. Rises with the logarithm of the gang's size up to `DANGER_PEAK_PILOTS`, and falls evenly with age to half of that at the end of `GANG_WINDOW_MS`. A negative age counts as fresh. A gang of `DANGER_PEAK_PILOTS` or more is hotter at any age in the window than a fresh lone pilot.

---

### computeDangerHeat(systems: MapSystemNode[], gangs: MapGang[], nowMs: number): Map<string, number>
`gangHeat` of the hottest gang in each system's solar system, per `ap_map_system.id`. Gangs in one system never add up. Systems with no gang whose last kill is within `GANG_WINDOW_MS` of `nowMs` are absent.

**Parameters:**
- `systems` — the map's systems; gangs match on EVE solar-system id.
- `gangs` — the gangs about.
- `nowMs` — the end of the window.

---

### CAMP_MAX_AGE_MS
How long after its last kill on a gate a gang still looks like a camp: 30 minutes. What makes a camp besides is decided by `findGangs` (`./gangs`). A long fight on a gate meets the same rule.

---

### findPossibleCamps(systems: MapSystemNode[], gangs: MapGang[], nowMs: number): Map<string, number>
Pilots in each system's possible camp, per `ap_map_system.id`. With several in one system, the one with the most pilots. Systems without one whose last kill on the gate is within `CAMP_MAX_AGE_MS` of `nowMs` are absent.

---

### CAMP_PICKS
How many camps `pickCamps` names: five.

---

### pickCamps(systems: MapSystemNode[], gangs: MapGang[], nowMs: number): CampPick[]
The map's possible camps by the same age rule, each gate of a system on its own, with the system's alias or name. Most pilots first, then the latest to kill, up to `CAMP_PICKS`. Camps in systems that are not in `systems` are left out.
