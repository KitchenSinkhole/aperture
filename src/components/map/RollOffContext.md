## RollOffContext.tsx

**Purpose:** Works out which systems the connections marked as rolling would cut off from Home, and hands the result to each system tile and rolling badge through its own subscription.
**File:** `src/components/map/RollOffContext.tsx`

---

### RollOffProvider

Wraps the canvas's `ReactFlow`. Derives everything from its props with one `computeRollOff` call, so it follows optimistic and realtime changes without an event of its own. Nothing is stored or sent.

**Props:**
| Prop | Type | Required | Description |
|---|---|---|---|
| systems | readonly MapSystemNode[] | yes | Visible systems. |
| connections | readonly MapConnectionEdge[] | yes | Connections, with their `isRolling` flags. |
| homeMapSystemId | string \| null | yes | The map's Home (`ap_map_system.id`). |
| pilotsHidden | boolean | yes | Blackout hides other accounts' pilots from this viewer. |
| children | ReactNode | yes | The canvas subtree. |

### useIsRollingOff(mapSystemId: string): boolean

Whether the system would lose its way to Home once every rolling connection is gone. The caller re-renders only when its own answer flips. `false` outside a provider.

### useRollOffStake(connectionId: string): RollOffStake

What one rolling connection puts at stake on its own. Subscribes to the whole map's presence, so it belongs in something mounted only while it is being read (an open tooltip). Needs `MapPresenceProvider` above it to count pilots.

### RollOffStake (type)

- `hasHome: boolean` — false when the map has no Home among its visible systems, so nothing can be worked out.
- `systems: number` — systems this connection alone would cut off. Can be 0 while systems are marked: two rolling sides of a loop cut it off only together.
- `pilots: number | null` — visible pilots in those systems; `null` while `pilotsHidden`, when a count would be misleading.

### Depends On
- `@/lib/map/subchainGraph` (`computeRollOff`)
- `./MapPresenceContext` (`usePresenceForMap`)
- `@/lib/map/loadMap` (`MapConnectionEdge`, `MapSystemNode` types)
