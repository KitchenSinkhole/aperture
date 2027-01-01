## gangs.test.ts

**Purpose:** Unit coverage for grouping kills into gangs (`src/lib/map/gangs.ts`).
**File:** `tests/unit/gangs.test.ts`

### Coverage
- Kills sharing a pilot are one gang, kills sharing none are separate, and gangs never span systems.
- Every order of three linked kills gives the same gang.
- NPC-only kills give no gang, and NPCs on a player kill are not counted as pilots.
- A gang with one pilot of the viewer's corporation or alliance is left out whole; a viewer without either id matches nobody.
- Malformed attackers are skipped without losing the kill; a body without an attacker list gives no gang.
