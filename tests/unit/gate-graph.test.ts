import { describe, expect, it } from 'vitest';
import { bfs, buildGateAdjacency, ZARZAKH_SYSTEM_ID } from '@/lib/map/gateGraph';
import { nearestHubOnGraph } from '@/lib/map/hubDistance';
import { planRoutesOnGraph } from '@/lib/map/routePlanner';
import type { RoutePrefs } from '@/types';

// Real SDE ids: Zarzakh's gates join Metropolis (Turnur) and Delve (G-0Q86), 2
// jumps apart through it. A pilot entering Zarzakh is locked to the gate they
// arrived by, so the flyable route between them is the long way round.
const TURNUR = 30002086;
const G_0Q86 = 30001041;
const ZARZAKH = ZARZAKH_SYSTEM_ID;
// Synthetic stand-ins for the long way round.
const LONG_A = 1;
const LONG_B = 2;

const EDGES = [
  { from: TURNUR, to: ZARZAKH },
  { from: ZARZAKH, to: TURNUR },
  { from: G_0Q86, to: ZARZAKH },
  { from: ZARZAKH, to: G_0Q86 },
  { from: TURNUR, to: LONG_A },
  { from: LONG_A, to: LONG_B },
  { from: LONG_B, to: G_0Q86 },
];
const ADJ = buildGateAdjacency(EDGES);

const PREFS: RoutePrefs = {
  safety: 'shortest',
  minShipClass: null,
  avoidReduced: false,
  avoidCritical: false,
  avoidEol: false,
  includeEveScout: false,
};

function plan(source: number, destination: number, allowZarzakh: boolean, adjacency = ADJ) {
  const [result] = planRoutesOnGraph({
    adjacency,
    trueSec: new Map(),
    overlay: [],
    onMapSystemIds: new Set(),
    sourceSystemId: source,
    destinationSystemIds: [destination],
    prefs: PREFS,
    allowZarzakh,
  });
  if (!result) throw new Error('expected a route plan');
  return { ...result, path: result.hops.map((h) => h.systemId) };
}

describe('buildGateAdjacency', () => {
  it('keeps Zarzakh and indexes every gate in both directions', () => {
    expect(ADJ.get(ZARZAKH)).toEqual(expect.arrayContaining([TURNUR, G_0Q86]));
    expect(buildGateAdjacency([{ from: 1, to: 2 }])).toEqual(
      new Map([
        [1, [2]],
        [2, [1]],
      ]),
    );
  });

  it('keeps only edges with both endpoints in restrictToSystems', () => {
    const adjacency = buildGateAdjacency(EDGES, new Set([TURNUR, LONG_A, LONG_B]));
    expect(bfs(adjacency, TURNUR).get(LONG_B)).toBe(2);
    expect(bfs(adjacency, TURNUR).has(G_0Q86)).toBe(false);
  });
});

describe('bfs within a number of jumps', () => {
  it('reaches systems at the limit and none beyond it', () => {
    expect(bfs(ADJ, TURNUR, 2)).toEqual(
      new Map([
        [TURNUR, 0],
        [ZARZAKH, 1],
        [LONG_A, 1],
        [LONG_B, 2],
      ]),
    );
  });
});

describe('Zarzakh as a dead end in BFS', () => {
  it('reaches Zarzakh but measures nothing through it', () => {
    const dist = bfs(ADJ, TURNUR);
    expect(dist.get(ZARZAKH)).toBe(1);
    expect(dist.get(G_0Q86)).toBe(3);
  });

  it('leaves Zarzakh when it is the source', () => {
    expect(bfs(ADJ, ZARZAKH).get(G_0Q86)).toBe(1);
  });

  it('gives Zarzakh a hub distance without routing other systems through it', () => {
    const dist = nearestHubOnGraph(ADJ, [{ systemId: TURNUR, name: 'Turnur' }]);
    expect(dist.get(ZARZAKH)?.jumps).toBe(1);
    expect(dist.get(G_0Q86)?.jumps).toBe(3);
  });
});

describe('route planner and the Zarzakh opt-in', () => {
  it('never routes through Zarzakh by default', () => {
    const route = plan(TURNUR, G_0Q86, false);
    expect(route.jumps).toBe(3);
    expect(route.path).toEqual([TURNUR, LONG_A, LONG_B, G_0Q86]);
  });

  it('routes through Zarzakh when the account allows it', () => {
    const route = plan(TURNUR, G_0Q86, true);
    expect(route.jumps).toBe(2);
    expect(route.path).toEqual([TURNUR, ZARZAKH, G_0Q86]);
  });

  it('still routes to Zarzakh, and out of it, by default', () => {
    expect(plan(TURNUR, ZARZAKH, false).path).toEqual([TURNUR, ZARZAKH]);
    expect(plan(ZARZAKH, G_0Q86, false).path).toEqual([ZARZAKH, G_0Q86]);
  });

  it('reports unreachable rather than passing through Zarzakh', () => {
    const onlyThroughZarzakh = buildGateAdjacency(EDGES.slice(0, 4));
    expect(plan(TURNUR, G_0Q86, false, onlyThroughZarzakh).reachable).toBe(false);
    expect(plan(TURNUR, G_0Q86, true, onlyThroughZarzakh).reachable).toBe(true);
  });
});
