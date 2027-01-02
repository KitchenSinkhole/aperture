## gateGraph.ts

**Purpose:** Shared gate-graph primitives — load the stargate adjacency from `universe_stargate_edge` and run BFS over it. Used by both the read-only route module and the SDE hub-proximity precompute.
**File:** `src/lib/map/gateGraph.ts`

---

### ZARZAKH_SYSTEM_ID
`30100000`. Zarzakh is a dead end for every traversal: a pilot entering it is locked to the gate they arrived by, though the SDE lists its gates as ordinary stargates. Its edges stay in the adjacency; `bfs`, `nearestHubOnGraph` and the route planner reach it but don't expand it (unless it is the source, or the planner's per-account opt-in is on).

---

### buildGateAdjacency(edges, restrictToSystems?: ReadonlySet<number>): Map<number, number[]>
Pure: builds a bidirectional adjacency map (system id → neighbor system ids) from `{ from, to }` stargate edges. Stargates are treated as undirected; both directions are indexed defensively.

**Parameters:**
- `edges` — stargate edges as `{ from, to }` system ids.
- `restrictToSystems` — when given, keeps only edges where **both** endpoints are in the set, producing a subgraph (e.g. high-sec-only). Systems outside the set become unreachable.

**Returns:** Adjacency map keyed by EVE solar-system id.

---

### loadGateGraph(restrictToSystems?: ReadonlySet<number>): Promise<Map<number, number[]>>
`buildGateAdjacency` over the full `universe_stargate_edge` table.

---

### bfs(adjacency: Map<number, number[]>, source: number, maxJumps?: number): Map<number, number>
Breadth-first search yielding gate-jump distance from `source` to every system reachable within `maxJumps` (default: no limit). Distance to `source` is 0; systems out of reach are absent from the map. Zarzakh is reached but never expanded unless it is `source`.

### Notes
- **No `import 'server-only'`.** Used by both server components (via `route.ts`, which carries the guard) and job code under plain Node (`hubProximity.ts`, called from the SDE ingest job). Same precedent as `systemNode.ts`.

### Depends on
- `@/db/client` (`db`), `@/db/schema` (`universeStargateEdge`).
