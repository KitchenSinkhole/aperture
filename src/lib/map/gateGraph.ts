// No `import 'server-only'`: consumed both by server-component code (via
// `route.ts`, which carries the guard) and by job code that runs under plain
// Node (`src/lib/sde/hubProximity.ts`, called from the SDE ingest job), which
// would crash on the `server-only/index.js` throw. Same precedent as
// `src/lib/map/systemNode.ts`.
import { db } from '@/db/client';
import { universeStargateEdge } from '@/db/schema';

/**
 * A pilot entering Zarzakh is locked to the gate they arrived by, so it is a
 * dead end: reachable, and left again from where it starts, but never passed
 * through — yet the SDE lists its gates as ordinary stargates into Delve,
 * Fountain, Genesis and Metropolis. Traversals stop at it unless it is the
 * source (or the route planner's per-account opt-in is on).
 */
export const ZARZAKH_SYSTEM_ID = 30100000;

/**
 * Bidirectional gate adjacency from a stargate edge list.
 *
 * Stargates are treated as undirected — both directions are indexed so a
 * single-direction SDE row doesn't break traversal.
 *
 * When `restrictToSystems` is given, only edges whose **both** endpoints are in
 * the set are kept, yielding a subgraph (e.g. high-sec-only routing). Systems
 * outside the set become unreachable.
 */
export function buildGateAdjacency(
  edges: ReadonlyArray<{ from: number; to: number }>,
  restrictToSystems?: ReadonlySet<number>,
): Map<number, number[]> {
  const adjacency = new Map<number, number[]>();
  for (const e of edges) {
    if (restrictToSystems && (!restrictToSystems.has(e.from) || !restrictToSystems.has(e.to))) {
      continue;
    }
    pushEdge(adjacency, e.from, e.to);
    pushEdge(adjacency, e.to, e.from);
  }
  return adjacency;
}

/** `buildGateAdjacency` over the whole `universe_stargate_edge` table. */
export async function loadGateGraph(
  restrictToSystems?: ReadonlySet<number>,
): Promise<Map<number, number[]>> {
  const edges = await db
    .select({ from: universeStargateEdge.fromSystemId, to: universeStargateEdge.toSystemId })
    .from(universeStargateEdge);
  return buildGateAdjacency(edges, restrictToSystems);
}

function pushEdge(adjacency: Map<number, number[]>, from: number, to: number): void {
  const list = adjacency.get(from);
  if (list) list.push(to);
  else adjacency.set(from, [to]);
}

/**
 * Breadth-first gate-jump distances from `source` to every system reachable
 * within `maxJumps`.
 * Zarzakh is a dead end: reached, never expanded unless it is the source.
 */
export function bfs(
  adjacency: Map<number, number[]>,
  source: number,
  maxJumps = Infinity,
): Map<number, number> {
  const dist = new Map<number, number>([[source, 0]]);
  const queue: number[] = [source];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++]!;
    if (current === ZARZAKH_SYSTEM_ID && current !== source) continue;
    const currentDist = dist.get(current)!;
    if (currentDist >= maxJumps) break;
    for (const next of adjacency.get(current) ?? []) {
      if (!dist.has(next)) {
        dist.set(next, currentDist + 1);
        queue.push(next);
      }
    }
  }
  return dist;
}
