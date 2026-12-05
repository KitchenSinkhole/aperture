import { describe, expect, it } from 'vitest';

import { heatColor, heatSpots } from '@/lib/map/heatmap';
import { computeScanHeat } from '@/lib/map/scanHeat';
import type { MapSignature, MapSystemNode } from '@/types';

const NOW = Date.parse('2026-01-02T00:00:00Z');
const THRESHOLD = 60;
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const system = (id: string, name = 'J123456') =>
  ({ id, name, statics: [] }) as unknown as MapSystemNode;

const sig = (mapSystemId: string, minutesOld: number, scanned = true) =>
  ({
    mapSystemId,
    groupKey: scanned ? 'relic' : null,
    typeId: null,
    mapConnectionId: null,
    updatedAt: ago(minutesOld),
  }) as unknown as MapSignature;

const heatOf = (sigs: MapSignature[], name?: string) =>
  computeScanHeat([system('1', name)], sigs, THRESHOLD, NOW).get('1') ?? 0;

describe('computeScanHeat', () => {
  it('gives a never-scanned wormhole system full heat', () => {
    expect(heatOf([])).toBe(1);
  });

  it('treats a system with statics as a wormhole whatever its name', () => {
    const thera = { id: '1', name: 'Thera', statics: [{ label: 'C3', typeId: 1 }] };
    expect(computeScanHeat([thera as unknown as MapSystemNode], [], THRESHOLD, NOW).get('1')).toBe(
      1,
    );
  });

  it('leaves empty known space, and a freshly scanned system, cold', () => {
    expect(computeScanHeat([system('1', 'Jita')], [], THRESHOLD, NOW).size).toBe(0);
    expect(computeScanHeat([system('1')], [sig('1', 5)], THRESHOLD, NOW).size).toBe(0);
  });

  it('rises with each unscanned signature, up to full heat', () => {
    const unscanned = (n: number) => heatOf(Array.from({ length: n }, () => sig('1', 1, false)));
    expect(unscanned(1)).toBeGreaterThan(0);
    expect(unscanned(2)).toBeGreaterThan(unscanned(1));
    expect(unscanned(20)).toBe(1);
  });

  it('adds staleness only past the threshold, rising with age to a ceiling', () => {
    const stale = (minutes: number) => heatOf([sig('1', minutes)]);
    expect(stale(THRESHOLD)).toBe(0);
    expect(stale(THRESHOLD + 1)).toBeGreaterThan(0);
    expect(stale(THRESHOLD * 2)).toBeGreaterThan(stale(THRESHOLD + 1));
    expect(stale(THRESHOLD * 4)).toBeLessThan(1);
    expect(stale(THRESHOLD * 40)).toBe(stale(THRESHOLD * 4));
  });

  it('ages a system by its newest signature', () => {
    expect(heatOf([sig('1', 600), sig('1', 5)])).toBe(0);
  });

  it('adds unscanned and stale heat together', () => {
    const both = heatOf([sig('1', 120, false)]);
    expect(both).toBeCloseTo(heatOf([sig('1', 1, false)]) + heatOf([sig('1', 120)]));
  });

  it('applies to known space that has signatures needing attention', () => {
    expect(heatOf([sig('1', 1, false)], 'Jita')).toBeGreaterThan(0);
  });

  it('does not call an unparseable timestamp stale', () => {
    expect(heatOf([{ ...sig('1', 1), updatedAt: 'nonsense' }])).toBe(0);
  });
});

describe('heatSpots', () => {
  const heat = new Map([['1', 0.5]]);

  it('centres a spot on a measured system node', () => {
    const node = {
      id: '1',
      type: 'system',
      position: { x: 100, y: 200 },
      measured: { width: 200, height: 60 },
    };
    expect(heatSpots([node], heat)).toEqual([{ id: '1', x: 200, y: 230, heat: 0.5 }]);
  });

  it('follows the node position and has a fallback size', () => {
    const at = (x: number) =>
      heatSpots([{ id: '1', type: 'system', position: { x, y: 0 } }], heat)[0]!;
    expect(at(300).x - at(0).x).toBe(300);
    expect(at(0).y).toBeGreaterThan(0);
  });

  it('skips cold systems and other node types', () => {
    const position = { x: 0, y: 0 };
    expect(
      heatSpots(
        [
          { id: '2', type: 'system', position },
          { id: '1', type: 'note', position },
        ],
        heat,
      ),
    ).toEqual([]);
  });
});

describe('heatColor', () => {
  it('runs along each heatmap ramp and clamps', () => {
    expect(heatColor('scanNeed', 0)).toBe('hsl(45 95% 52%)');
    expect(heatColor('scanNeed', 1)).toBe('hsl(0 95% 52%)');
    expect(heatColor('gas', 1)).toBe('hsl(285 90% 55%)');
    expect(heatColor('ore', 0)).toBe('hsl(30 6% 66%)');
    expect(heatColor('ore', 7)).toBe(heatColor('ore', 1));
    expect(heatColor('ore', -1)).toBe(heatColor('ore', 0));
  });
});
