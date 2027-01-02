## subchainGraph.ts

**Purpose:** Pure, client+server-shared graph traversal over a map's systems and connections — the subchain hanging off a head system, the set cut off from Home, the set that rolling holes would cut off, hop distance from Home, and a system's direct neighbours.
**File:** `src/lib/map/subchainGraph.ts`

No `server-only` import: the client uses it to preview/highlight the doomed set; the server re-runs it authoritatively before deleting.

A subchain = head + every system **orphaned from the anchor** by removing the head (the keep-side root is the map's Home when set, else a user-picked neighbour). The anchor side, the head's parent, and anything still reachable from the anchor via a loop are all preserved.

---

### computeSubchain(args): Set<string>
Returns the head plus everything orphaned from `args.anchorId` by removing `args.headId`, computed as `(reachable from anchor) \ (reachable from anchor with head removed)` over the undirected graph built from `args.systems` + `args.connections`. If the head is already disconnected from the anchor, the head's whole connected component is returned instead.

**Parameters:**
- `args.systems` — visible systems (`{ id }`, where `id` is `ap_map_system.id` as a string). Defines the node set; edges to non-members are ignored.
- `args.connections` — edges (`{ source, target }`, both `ap_map_system.id`s). Treated as undirected.
- `args.headId` — the system being deleted; the traversal root.
- `args.anchorId` — the keep-side barrier; never entered, never in the result.

**Returns:** Set of `ap_map_system.id`s to delete (includes `headId`, excludes `anchorId`). Empty when `headId === anchorId` or `headId` isn't in `systems`.

---

### computeDisconnected(args): Set<string>
Returns every system in `args.systems` with no path back to `args.homeId` over the undirected graph built from `args.systems` + `args.connections`. Computed as `systems \ (reachable from home)`. Powers the "delete disconnected" pane action.

**Parameters:**
- `args.systems` — visible systems (`{ id }`, `ap_map_system.id` as a string). Defines the node set.
- `args.connections` — edges (`{ source, target }`); treated as undirected, scope-agnostic.
- `args.homeId` — the Home system; the reachability root, never in the result.

**Returns:** Set of disconnected `ap_map_system.id`s (excludes `homeId`). Empty when `homeId` isn't in `systems`.

---

### computeRollOff(args): { cutOff: Set<string>; byConnection: Map<string, Set<string>> }
Returns the systems that reach `args.homeId` now and would not once rolling connections are gone. Systems already disconnected from Home are never included, nor is the Home itself.

**Parameters:**
- `args.systems` — visible systems (`{ id }`, `ap_map_system.id` as a string). Defines the node set.
- `args.connections` — edges (`{ id, source, target, isRolling }`, `id` being `ap_map_connection.id`); treated as undirected, scope-agnostic. Parallel connections between the same two systems count separately.
- `args.homeId` — the Home system; the reachability root. `null` when no Home is set.

**Returns:** both fields are empty when `homeId` is `null` or isn't in `systems`, or when nothing is rolling.
- `cutOff` — `ap_map_system.id`s lost with every rolling connection removed together.
- `byConnection` — one entry per rolling connection, holding the `ap_map_system.id`s lost with that connection alone removed. An entry can be empty while `cutOff` is not: two rolling sides of a loop cut it off only together.

---

### hopsFromHome(args): Map<string, number>
BFS hop distance from `args.homeId` to every reachable system, over the undirected graph built from `args.systems` + `args.connections`.

**Parameters:**
- `args.systems` — visible systems (`{ id }`, `ap_map_system.id` as a string). Defines the node set.
- `args.connections` — edges (`{ source, target }`); treated as undirected, scope-agnostic.
- `args.homeId` — the Home system; the BFS root. `null` when no Home is set.

**Returns:** Map of `ap_map_system.id` to hop count, with the Home itself at `0`. A system with no path back to Home is absent from the map. Empty when `homeId` is `null` or isn't in `systems`.

---

### neighborsOf(connections, systemId): string[]
Direct neighbours of `systemId`, deduplicated and order-stable by first appearance in `connections`. Powers the no-Home fallback submenu (pick which neighbour to keep).

**Returns:** Array of neighbouring `ap_map_system.id`s.
