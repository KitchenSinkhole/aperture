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
- A gang with any pilot of the viewer's corporation or alliance is left out whole, including its kills that no such pilot was on. An NPC corporation (ids 1,000,000 to 1,999,999) never counts as the viewer's own, since its members are strangers to each other. A viewer's `null` id matches nobody.

**Parameters:**
- `kills` — the kills to group.
- `viewer` — the corporation and alliance whose gangs are left out.

**Returns:** One `MapGang` per gang, in no particular order. It carries counts and times only, never a pilot, corporation or alliance.

---

### Types
- `GangKill` — `{ systemId: number; killedAt: Date; attackers: unknown }`, `attackers` being the raw array of the cached killmail body.
- `GangViewer` — `{ corporationId: number | null; allianceId: number | null }`.
