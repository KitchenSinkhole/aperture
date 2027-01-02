import { describe, expect, it } from 'vitest';

import {
  computeIskHeat,
  computeKillHeat,
  computeLatestKillHeat,
  latestKillHeat,
} from '@/lib/map/killHeat';
import type { MapSystemNode, RecentMapKill } from '@/types';

const NOW = Date.parse('2026-05-01T12:00:00Z');
const SYSTEMS = [{ id: '1', systemId: 100 }] as unknown as MapSystemNode[];

const kills = (count: number, minutesAgo = 5, systemId = 100): RecentMapKill[] =>
  Array.from({ length: count }, (_, i) => ({
    killmailId: String(i),
    systemId,
    killedAt: new Date(NOW - minutesAgo * 60_000).toISOString(),
  }));

const heatFor = (list: RecentMapKill[]) => computeKillHeat(SYSTEMS, list, NOW).get('1');

describe('computeKillHeat', () => {
  it('leaves a quiet system out', () => {
    expect(heatFor([])).toBeUndefined();
    expect(heatFor(kills(3, 5, 999))).toBeUndefined();
  });

  it('starts at one kill and peaks at ten', () => {
    expect(heatFor(kills(1))).toBe(0.25);
    expect(heatFor(kills(4))).toBeCloseTo(0.5);
    expect(heatFor(kills(10))).toBe(1);
    expect(heatFor(kills(250))).toBe(1);
  });

  it('only counts the last hour', () => {
    expect(heatFor(kills(5, 61))).toBeUndefined();
    expect(heatFor([...kills(1, 60), ...kills(9, 61)])).toBe(0.25);
  });
});

describe('latest kill heat', () => {
  const latest = (list: RecentMapKill[]) => computeLatestKillHeat(SYSTEMS, list, NOW).get('1');
  const at = (minutes: number) => latestKillHeat(minutes * 60_000);

  it('is brightest for the first minute, including a clock running behind', () => {
    expect(at(1)).toBe(1);
    expect(at(0)).toBe(1);
    expect(at(-3)).toBe(1);
  });

  it('keeps only fresh kills bright and backs off steadily to the faintest at six hours', () => {
    expect(at(2)).toBeGreaterThan(0.8);
    expect(at(3)).toBeLessThan(0.8);
    expect(at(15)).toBeLessThan(0.5);
    expect(at(60)).toBeLessThan(0.35);
    expect(at(180)).toBeLessThan(0.2);
    expect(at(360)).toBeCloseTo(0.15);
    const curve = [1, 2, 5, 15, 30, 60, 180, 360].map(at);
    expect(curve).toEqual([...curve].sort((a, b) => b - a));
    expect(new Set(curve).size).toBe(curve.length);
  });

  it("goes by a system's newest kill, however many older ones there are", () => {
    expect(latest([...kills(50, 120), ...kills(1, 10), ...kills(50, 200)])).toBe(at(10));
  });

  it('drops systems with nothing in six hours', () => {
    expect(latest(kills(4, 361))).toBeUndefined();
    expect(latest(kills(1, 5, 999))).toBeUndefined();
  });
});

describe('computeIskHeat', () => {
  const heatOf = (iskDestroyed: number, systemId = 100) =>
    computeIskHeat(SYSTEMS, [{ systemId, iskDestroyed }]).get('1');

  it('is weakest up to 10M and strongest from 10B', () => {
    expect(heatOf(50_000)).toBe(0.25);
    expect(heatOf(10e6)).toBe(0.25);
    expect(heatOf(11e6)).toBeGreaterThan(0.25);
    expect(heatOf(9e9)).toBeLessThan(1);
    expect(heatOf(10e9)).toBe(1);
    expect(heatOf(500e9)).toBe(1);
  });

  it('rises by the same step for every tenfold in between', () => {
    expect(heatOf(100e6)).toBeCloseTo(0.5);
    expect(heatOf(10e6 * Math.sqrt(1000))).toBeCloseTo(0.625);
    expect(heatOf(1e9)).toBeCloseTo(0.75);
  });

  it('leaves out a system with no valued kill', () => {
    expect(computeIskHeat(SYSTEMS, []).size).toBe(0);
    expect(heatOf(0)).toBeUndefined();
    expect(heatOf(1e9, 999)).toBeUndefined();
  });
});
