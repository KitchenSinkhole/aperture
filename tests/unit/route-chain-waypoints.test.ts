import { describe, expect, it } from 'vitest';
import { routeChainWaypoints } from '@/lib/map/routeSegments';
import type { RouteHop, RoutePlan } from '@/types';

type Space = 'K' | 'J';

/** Compact hop: `[systemId, via, space]`. */
function plan(hops: Array<[number, RouteHop['via'], Space?]>, reachable = true): RoutePlan {
  return {
    destinationSystemId: hops.at(-1)?.[0] ?? 0,
    destinationName: 'Dest',
    reachable,
    jumps: Math.max(hops.length - 1, 0),
    hops: hops.map(([systemId, via, space = 'K']) => ({
      systemId,
      name: space === 'J' ? `J${100000 + systemId}` : `K${systemId}`,
      security: space === 'J' ? 'C3' : 'H',
      securityStatus: null,
      via,
      connectionId: null,
      onMap: true,
      tag: null,
      viaSigId: null,
    })),
  };
}

/** Defaults to a pilot sitting at the route's origin. */
const run = (p: RoutePlan, pilotSystemId = p.hops[0]?.systemId ?? 0) =>
  routeChainWaypoints(p, { pilotSystemId });

describe('routeChainWaypoints', () => {
  it('gives the entry, the exit and the destination of a J-space chain', () => {
    const p = plan([[1, 'origin'], [2, 'gate'], [11, 'wh', 'J'], [12, 'wh', 'J'], [3, 'wh'], [4, 'gate']]);
    expect(run(p)).toEqual([2, 3, 4]);
  });

  it('counts a hole directly between two known-space systems', () => {
    expect(run(plan([[1, 'origin'], [2, 'gate'], [3, 'wh'], [4, 'gate']]))).toEqual([2, 3, 4]);
  });

  it('treats an EVE-Scout transit as one chain', () => {
    const p = plan([[1, 'origin'], [2, 'gate'], [11, 'eve_scout', 'J'], [3, 'eve_scout'], [4, 'gate']]);
    expect(run(p)).toEqual([2, 3, 4]);
  });

  it('does not stop at a known-space hub inside a chain', () => {
    const p = plan([[1, 'origin'], [2, 'gate'], [9, 'eve_scout'], [11, 'wh', 'J'], [3, 'wh'], [4, 'gate']]);
    expect(run(p)).toEqual([2, 3, 4]);
  });

  it('lists several chains in travel order', () => {
    const p = plan([
      [1, 'origin'], [2, 'gate'], [11, 'wh', 'J'], [3, 'wh'], [4, 'gate'],
      [12, 'wh', 'J'], [5, 'wh'], [6, 'gate'],
    ]);
    expect(run(p)).toEqual([2, 3, 4, 5, 6]);
  });

  it('lists both ends of a jumpbridge that separates two chains', () => {
    const p = plan([[1, 'origin'], [2, 'gate'], [3, 'wh'], [4, 'jumpbridge'], [5, 'wh']]);
    expect(run(p)).toEqual([2, 3, 4, 5]);
  });

  it('adds nothing for a jumpbridge', () => {
    expect(run(plan([[1, 'origin'], [2, 'jumpbridge'], [3, 'gate']]))).toEqual([3]);
  });

  it('does not repeat a destination that is the chain exit', () => {
    expect(run(plan([[1, 'origin'], [2, 'gate'], [11, 'wh', 'J']]))).toEqual([2, 11]);
  });

  it('adds a known-space origin entry only for a pilot who is elsewhere', () => {
    const p = plan([[1, 'origin'], [11, 'wh', 'J'], [3, 'wh'], [4, 'gate']]);
    expect(run(p)).toEqual([3, 4]);
    expect(run(p, 99)).toEqual([1, 3, 4]);
  });

  it('never adds a J-space origin', () => {
    const p = plan([[11, 'origin', 'J'], [3, 'wh'], [4, 'gate']]);
    expect(run(p, 99)).toEqual([3, 4]);
  });

  it('is just the destination for a pure gate route', () => {
    expect(run(plan([[1, 'origin'], [2, 'gate'], [3, 'gate']]))).toEqual([3]);
  });

  it('is empty for unreachable and origin-only routes', () => {
    expect(run(plan([], false))).toEqual([]);
    expect(run(plan([[1, 'origin']]))).toEqual([]);
  });
});
