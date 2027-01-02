## roll-off-highlight.test.tsx

**Purpose:** Component tests for the roll-off marks and the rolling badge's tooltip, rendering the real `SystemNode` and `ConnectionEdge` on a `ReactFlow` canvas inside `RollOffProvider` and `MapPresenceProvider`.
**File:** `tests/unit/roll-off-highlight.test.tsx`

---

### Covers
- **Marks:** ticking and clearing Rolling adds and removes the glow and "ROLL" label; a connection giving another way home removes them; they follow the Home when it is set, moved or cleared; the rally glow and the mark show together; only systems whose mark changed re-render.
- **Tooltip:** system and pilot counts (including none and the singular), no pilot count during Blackout, the count kept for a cleared viewer, the set-a-Home hint, and no claim for a hole that cuts nothing off on its own.

### Test notes
- `@/lib/realtime/useRealtime` is mocked; no database.
- Nodes carry explicit sizes and `handles`, and the canvas runs in `ConnectionMode.Loose`, because jsdom measures nothing and xyflow skips edges whose ends it can't place.
