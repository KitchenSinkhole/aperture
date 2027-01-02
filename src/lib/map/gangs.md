## gangs.ts

**Purpose:** Pure grouping of recent kills into the gangs behind them, and the rule for which of them look like a camp.
**File:** `src/lib/map/gangs.ts`

---

### GANG_WINDOW_MS
How far back a kill still places a gang: two hours. `findGangs` does not apply it; its caller selects the kills.

---

### CAMP_RANGE_M / CAMP_MIN_SPAN_MS
How close to a stargate a kill must be to count as made on it (100 km, in metres), and how far apart a gang's first and last kill on one gate must be to look like a camp (five minutes). No two gates of a system are within twice that range of each other.

---

### findGangs(kills: GangKill[], viewer: GangViewer, gates: GangGate[]): MapGang[]
Kills in one system that share a player attacker, directly or through other kills, are one gang, whatever order they come in. Gangs in different systems are never joined, even with the same pilots.

- `attackers` is decoded here: an entry without a readable `character_id` (an NPC, or a malformed one) is skipped, and a kill left with no player attacker counts for no gang.
- A gang is left out when more than half of its distinct pilots are on the viewer's own side: their corporation or alliance. At exactly half it is returned, and its own-side pilots count towards `pilots`. An NPC corporation (ids 1,000,000 to 1,999,999) never makes a side, since its members are strangers to each other, and a viewer's `null` id matches nobody.
- Own-side pilots do not join kills into one gang, so a pilot caught in friendly fire does not tie an enemy gang to their own fleet.
- A gang camps a gate when at least two of its kills are within `CAMP_RANGE_M` of it, the first and last of them at least `CAMP_MIN_SPAN_MS` apart. Each gate is judged by its own kills: kills elsewhere add nothing, and a camp's `pilots` and `lastAt` are those of the kills on its gate. How old a camp may be is for the caller to decide.
- `position`, the victim's, is decoded here too. Without a readable one a kill still counts for its gang but is on no gate. A system with no gate in `gates` has no camps.

**Parameters:**
- `kills` — the kills to group.
- `viewer` — the corporation and alliance that make up the viewer's own side.
- `gates` — the stargates of the kills' systems, as far as their positions are known.

**Returns:** One `MapGang` per gang, in no particular order. It carries counts, times and the systems camped gates lead to, never a pilot, corporation or alliance.

---

### Types
- `GangKill` — `{ systemId: number; killedAt: Date; attackers: unknown; position: unknown }`, the last two being the raw attacker array and the victim's raw position from the cached killmail body.
- `GangGate` — `{ systemId: number; leadsTo: string; position: { x; y; z } }`, a stargate in `systemId`, named by the system it leads to, in metres like a killmail.
- `GangViewer` — `{ corporationId: number | null; allianceId: number | null }`.
