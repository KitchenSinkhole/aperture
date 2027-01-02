import { describe, expect, it } from 'vitest';
import {
  computeDisconnected,
  computeRollOff,
  computeSubchain,
  hopsFromHome,
  neighborsOf,
} from '@/lib/map/subchainGraph';

/** Helper: build the system + connection refs from a compact edge list. */
function graph(edges: Array<[string, string]>) {
  const ids = new Set<string>();
  for (const [a, b] of edges) {
    ids.add(a);
    ids.add(b);
  }
  return {
    systems: [...ids].map((id) => ({ id })),
    connections: edges.map(([source, target]) => ({ source, target })),
  };
}

const sorted = (s: Set<string>) => [...s].sort();

describe('computeSubchain', () => {
  it('takes the whole tail of a linear chain (head + everything past it)', () => {
    // Home — R — N — A — B, anchored on Home.
    const g = graph([
      ['Home', 'R'],
      ['R', 'N'],
      ['N', 'A'],
      ['A', 'B'],
    ]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'Home' });
    // From N, the anchor (Home) blocks the path back through R, so R is the
    // boundary — N, A, B go; Home and R stay.
    expect(sorted(out)).toEqual(['A', 'B', 'N']);
  });

  it('sweeps every branch hanging off the head', () => {
    // N has two children A and C (with C—D); all are downstream of N.
    const g = graph([
      ['Home', 'N'],
      ['N', 'A'],
      ['A', 'B'],
      ['N', 'C'],
      ['C', 'D'],
    ]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'Home' });
    expect(sorted(out)).toEqual(['A', 'B', 'C', 'D', 'N']);
  });

  it('keeps systems still reachable via a loop, deleting only the orphaned head', () => {
    // N — A — B and B also loops back to Home. Removing N leaves A and B still
    // reachable from Home (Home — B — A), so they survive; only N is orphaned.
    const g = graph([
      ['Home', 'N'],
      ['N', 'A'],
      ['A', 'B'],
      ['B', 'Home'],
    ]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'Home' });
    expect(sorted(out)).toEqual(['N']);
    expect(out.has('Home')).toBe(false);
  });

  it('keeps the head’s parent (the system between head and anchor)', () => {
    // Home — R — N — A — B. R is N's parent; it stays reachable from Home after
    // N is removed, so only N, A, B are deleted (covered by the linear case too,
    // asserted explicitly here for the parent-preservation invariant).
    const g = graph([
      ['Home', 'R'],
      ['R', 'N'],
      ['N', 'A'],
      ['A', 'B'],
    ]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'Home' });
    expect(out.has('R')).toBe(false);
    expect(out.has('Home')).toBe(false);
  });

  it('removes the whole component when the head is already cut off from the anchor', () => {
    // Home sits alone; N—A—B is a detached cluster (hole already gone).
    const g = graph([
      ['Home', 'R'],
      ['N', 'A'],
      ['A', 'B'],
    ]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'Home' });
    expect(sorted(out)).toEqual(['A', 'B', 'N']);
  });

  it('deletes only the head when it is a leaf hanging off the anchor', () => {
    const g = graph([['Home', 'N']]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'Home' });
    expect(sorted(out)).toEqual(['N']);
  });

  it('keeps the chosen keep-side neighbour when anchoring on a neighbour (no Home)', () => {
    // No Home: anchor on R (keep side). N's other branch (A, B) is deleted.
    const g = graph([
      ['R', 'N'],
      ['N', 'A'],
      ['A', 'B'],
    ]);
    const out = computeSubchain({ ...g, headId: 'N', anchorId: 'R' });
    expect(sorted(out)).toEqual(['A', 'B', 'N']);
    expect(out.has('R')).toBe(false);
  });

  it('returns empty when head and anchor are the same node', () => {
    const g = graph([['Home', 'N']]);
    expect(computeSubchain({ ...g, headId: 'N', anchorId: 'N' }).size).toBe(0);
  });

  it('returns empty when the head is not a known system', () => {
    const g = graph([['Home', 'N']]);
    expect(computeSubchain({ ...g, headId: 'ghost', anchorId: 'Home' }).size).toBe(0);
  });
});

describe('computeDisconnected', () => {
  it('returns empty when every system is reachable from Home', () => {
    // Home — R — N — A, all one chain.
    const g = graph([
      ['Home', 'R'],
      ['R', 'N'],
      ['N', 'A'],
    ]);
    expect(computeDisconnected({ ...g, homeId: 'Home' }).size).toBe(0);
  });

  it('returns an island cut off from Home, keeping the Home chain', () => {
    // Home — R is the live chain; X — Y is a detached island.
    const g = graph([
      ['Home', 'R'],
      ['X', 'Y'],
    ]);
    const out = computeDisconnected({ ...g, homeId: 'Home' });
    expect(sorted(out)).toEqual(['X', 'Y']);
  });

  it('returns a lone floating system with no connections', () => {
    // Float has no edges, so the helper won't include it — add it explicitly.
    const g = graph([['Home', 'R']]);
    const systems = [...g.systems, { id: 'Float' }];
    const out = computeDisconnected({ systems, connections: g.connections, homeId: 'Home' });
    expect(sorted(out)).toEqual(['Float']);
  });

  it('returns empty when Home is not a known system', () => {
    const g = graph([['X', 'Y']]);
    expect(computeDisconnected({ ...g, homeId: 'Home' }).size).toBe(0);
  });

  it('never includes the Home itself', () => {
    const g = graph([
      ['Home', 'R'],
      ['X', 'Y'],
    ]);
    expect(computeDisconnected({ ...g, homeId: 'Home' }).has('Home')).toBe(false);
  });
});

describe('computeRollOff', () => {
  /** Like `graph`, with each edge's id written `source-target`; `rolling` lists the ids being rolled. */
  function rollGraph(edges: Array<[string, string]>, rolling: string[]) {
    const g = graph(edges);
    return {
      systems: g.systems,
      connections: g.connections.map((c) => {
        const id = `${c.source}-${c.target}`;
        return { ...c, id, isRolling: rolling.includes(id) };
      }),
    };
  }
  const single = (out: ReturnType<typeof computeRollOff>, id: string) =>
    sorted(out.byConnection.get(id)!);

  it('returns the branch behind a rolling hole, leaving the Home side', () => {
    const g = rollGraph(
      [
        ['Home', 'R'],
        ['R', 'N'],
        ['N', 'A'],
        ['Home', 'B'],
      ],
      ['R-N'],
    );
    const out = computeRollOff({ ...g, homeId: 'Home' });
    expect(sorted(out.cutOff)).toEqual(['A', 'N']);
    expect([...out.byConnection.keys()]).toEqual(['R-N']);
    expect(single(out, 'R-N')).toEqual(['A', 'N']);
  });

  it('works when the hole was mapped from the far side towards Home', () => {
    const g = rollGraph([['N', 'Home']], ['N-Home']);
    expect(sorted(computeRollOff({ ...g, homeId: 'Home' }).cutOff)).toEqual(['N']);
  });

  it('returns nothing when a loop leaves another way home', () => {
    const g = rollGraph(
      [
        ['Home', 'A'],
        ['A', 'B'],
        ['B', 'Home'],
      ],
      ['Home-A'],
    );
    const out = computeRollOff({ ...g, homeId: 'Home' });
    expect(out.cutOff.size).toBe(0);
    expect(single(out, 'Home-A')).toEqual([]);
  });

  it('counts a second, non-rolling hole between the same systems as a way home', () => {
    const systems = [{ id: 'Home' }, { id: 'A' }];
    const connections = [
      { id: '1', source: 'Home', target: 'A', isRolling: true },
      { id: '2', source: 'Home', target: 'A', isRolling: false },
    ];
    const out = computeRollOff({ systems, connections, homeId: 'Home' });
    expect(out.cutOff.size).toBe(0);
    expect(single(out, '1')).toEqual([]);
  });

  it('cuts a loop off when both of its sides are rolling, though neither does alone', () => {
    const g = rollGraph(
      [
        ['Home', 'A'],
        ['A', 'B'],
        ['B', 'Home'],
      ],
      ['Home-A', 'B-Home'],
    );
    const out = computeRollOff({ ...g, homeId: 'Home' });
    expect(sorted(out.cutOff)).toEqual(['A', 'B']);
    expect(single(out, 'Home-A')).toEqual([]);
    expect(single(out, 'B-Home')).toEqual([]);
  });

  it('gives a rolling hole beyond another one only its own far side', () => {
    const g = rollGraph(
      [
        ['Home', 'A'],
        ['A', 'B'],
        ['B', 'C'],
      ],
      ['Home-A', 'B-C'],
    );
    const out = computeRollOff({ ...g, homeId: 'Home' });
    expect(sorted(out.cutOff)).toEqual(['A', 'B', 'C']);
    expect(single(out, 'Home-A')).toEqual(['A', 'B', 'C']);
    expect(single(out, 'B-C')).toEqual(['C']);
  });

  it('leaves out systems that were disconnected before', () => {
    // X — Y is an island, and its own rolling hole cuts nothing off from Home.
    const g = rollGraph(
      [
        ['Home', 'A'],
        ['X', 'Y'],
      ],
      ['Home-A', 'X-Y'],
    );
    const out = computeRollOff({ ...g, homeId: 'Home' });
    expect(sorted(out.cutOff)).toEqual(['A']);
    expect(single(out, 'X-Y')).toEqual([]);
  });

  it.each([
    ['is not set', null],
    ['is not among systems', 'ghost'],
  ])('returns nothing when the Home %s', (_, homeId) => {
    const g = rollGraph([['Home', 'A']], ['Home-A']);
    const out = computeRollOff({ ...g, homeId });
    expect(out.cutOff.size).toBe(0);
    expect(out.byConnection.size).toBe(0);
  });

  it('returns nothing when no connection is rolling', () => {
    const g = rollGraph([['Home', 'A']], []);
    const out = computeRollOff({ ...g, homeId: 'Home' });
    expect(out.cutOff.size).toBe(0);
    expect(out.byConnection.size).toBe(0);
  });
});

describe('hopsFromHome', () => {
  it('maps Home itself to 0', () => {
    const g = graph([['Home', 'R']]);
    expect(hopsFromHome({ ...g, homeId: 'Home' }).get('Home')).toBe(0);
  });

  it('increases distance along a linear chain', () => {
    const g = graph([
      ['Home', 'R'],
      ['R', 'N'],
      ['N', 'A'],
    ]);
    const out = hopsFromHome({ ...g, homeId: 'Home' });
    expect(out.get('Home')).toBe(0);
    expect(out.get('R')).toBe(1);
    expect(out.get('N')).toBe(2);
    expect(out.get('A')).toBe(3);
  });

  it('ties two systems at the same distance around a loop', () => {
    // Home — A — X and Home — B — X: both A and B are 1 hop, X is 2 hops
    // via either branch.
    const g = graph([
      ['Home', 'A'],
      ['Home', 'B'],
      ['A', 'X'],
      ['B', 'X'],
    ]);
    const out = hopsFromHome({ ...g, homeId: 'Home' });
    expect(out.get('A')).toBe(1);
    expect(out.get('B')).toBe(1);
    expect(out.get('X')).toBe(2);
  });

  it('takes the shorter of two unequal routes to the same system', () => {
    // Home — A — B (2 hops) and Home — C — D — B (3 hops). B must come out at
    // 2: a frontier expanded in insertion order reaches it through A first.
    const g = graph([
      ['Home', 'A'],
      ['A', 'B'],
      ['Home', 'C'],
      ['C', 'D'],
      ['D', 'B'],
    ]);
    const out = hopsFromHome({ ...g, homeId: 'Home' });
    expect(out.get('A')).toBe(1);
    expect(out.get('C')).toBe(1);
    expect(out.get('D')).toBe(2);
    expect(out.get('B')).toBe(2);
  });

  it('omits a system unreachable from Home', () => {
    const g = graph([
      ['Home', 'R'],
      ['X', 'Y'],
    ]);
    const out = hopsFromHome({ ...g, homeId: 'Home' });
    expect(out.has('X')).toBe(false);
    expect(out.has('Y')).toBe(false);
  });

  it('returns an empty map when homeId is null', () => {
    const g = graph([['Home', 'R']]);
    const out = hopsFromHome({ ...g, homeId: null });
    expect(out.size).toBe(0);
  });

  it('returns an empty map when homeId is not among systems', () => {
    const g = graph([['R', 'N']]);
    const out = hopsFromHome({ ...g, homeId: 'Home' });
    expect(out.size).toBe(0);
  });
});

describe('neighborsOf', () => {
  it('returns direct neighbours regardless of edge direction, deduplicated', () => {
    const connections = [
      { source: 'N', target: 'A' },
      { source: 'R', target: 'N' },
      { source: 'N', target: 'A' }, // duplicate edge
      { source: 'X', target: 'Y' },
    ];
    expect(neighborsOf(connections, 'N')).toEqual(['A', 'R']);
  });

  it('returns empty for an isolated system', () => {
    expect(neighborsOf([{ source: 'A', target: 'B' }], 'Z')).toEqual([]);
  });
});
