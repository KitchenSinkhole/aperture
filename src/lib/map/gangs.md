## gangs.ts

**Purpose:** Pure grouping of recent kills into the gangs behind them.
**File:** `src/lib/map/gangs.ts`

---

### GANG_WINDOW_MS
How far back a kill still places a gang: two hours. `findGangs` does not apply it; its caller selects the kills.

---

### findGangs(kills: GangKill[], viewer: GangViewer): MapGang[]
Kills in one system that share a player attacker, directly or through other kills, are one gang, whatever order they come in. Gangs in different systems are never joined, even with the same pilots.

- `attackers` is decoded here: an entry without a readable `character_id` (an NPC, or a malformed one) is skipped, and a kill left with no player attacker counts for no gang.
- A gang is left out when more than half of its distinct pilots are on the viewer's own side: their corporation or alliance. At exactly half it is returned, and its own-side pilots count towards `pilots`. An NPC corporation (ids 1,000,000 to 1,999,999) never makes a side, since its members are strangers to each other, and a viewer's `null` id matches nobody.
- Own-side pilots do not join kills into one gang, so a pilot caught in friendly fire does not tie an enemy gang to their own fleet.

**Parameters:**
- `kills` — the kills to group.
- `viewer` — the corporation and alliance that make up the viewer's own side.

**Returns:** One `MapGang` per gang, in no particular order. It carries counts and times only, never a pilot, corporation or alliance.

---

### Types
- `GangKill` — `{ systemId: number; killedAt: Date; attackers: unknown }`, `attackers` being the raw array of the cached killmail body.
- `GangViewer` — `{ corporationId: number | null; allianceId: number | null }`.
