import { describe, expect, it } from 'vitest';

import { computeDangerHeat, findPossibleCamps, isPossibleCamp } from '@/lib/map/dangerHeat';
import { HEAT_LEVELS } from '@/lib/map/heatField';
import type { MapGang, MapSystemNode } from '@/types';

const NOW = Date.parse('2026-05-01T12:00:00Z');
const MINUTE = 60_000;
const SYSTEMS = [
  { id: '1', systemId: 100 },
  { id: '2', systemId: 200 },
] as unknown as MapSystemNode[];

const gang = (
  pilots: number,
  { kills = 1, firstMs = 0, lastMs = 0, systemId = 100 } = {},
): MapGang => ({
  systemId,
  pilots,
  kills,
  firstAt: new Date(NOW - Math.max(firstMs, lastMs)).toISOString(),
  lastAt: new Date(NOW - lastMs).toISOString(),
});

describe('computeDangerHeat', () => {
  const heatOf = (...gangs: MapGang[]) => computeDangerHeat(SYSTEMS, gangs, NOW).get('1');
  const aged = (pilots: number, minutes: number) =>
    heatOf(gang(pilots, { lastMs: minutes * MINUTE }));

  it('rises with the size of the gang, up to fifteen pilots', () => {
    const heats = [1, 2, 5, 10, 15].map((pilots) => heatOf(gang(pilots))!);
    expect(heats).toEqual([...heats].sort((a, b) => a - b));
    expect(new Set(heats).size).toBe(5);
    expect(heats.at(-1)).toBe(1);
    expect(heatOf(gang(80))).toBe(1);
  });

  it('falls with age and ends with the window', () => {
    const heats = [0, 30, 60, 90, 120].map((minutes) => aged(6, minutes)!);
    expect(heats).toEqual([...heats].sort((a, b) => b - a));
    expect(new Set(heats).size).toBe(5);
    expect(aged(1, 120)).toBeGreaterThan(HEAT_LEVELS[0]!);
    expect(heatOf(gang(30, { lastMs: 120 * MINUTE + 1 }))).toBeUndefined();
  });

  it('treats a kill from a clock running ahead as fresh', () => {
    expect(aged(6, -3)).toBe(aged(6, 0));
  });

  it('keeps ten kills by one pilot below one kill by a fleet, however old', () => {
    const solo = heatOf(gang(1, { kills: 10, firstMs: 60 * MINUTE }))!;
    expect(solo).toBe(heatOf(gang(1)));
    expect(solo).toBeLessThan(aged(15, 0)!);
    expect(solo).toBeLessThan(aged(15, 120)!);
  });

  it('takes the hottest gang of a system, and leaves quiet systems out', () => {
    const solos = Array.from({ length: 10 }, () => gang(1));
    expect(heatOf(...solos)).toBe(heatOf(gang(1)));
    expect(heatOf(gang(1), gang(8), gang(2))).toBe(heatOf(gang(8)));
    expect([...computeDangerHeat(SYSTEMS, [gang(3, { systemId: 200 })], NOW).keys()]).toEqual([
      '2',
    ]);
  });
});

describe('possible camps', () => {
  const camp = { kills: 2, firstMs: 35 * MINUTE, lastMs: 30 * MINUTE };

  it('needs two kills five minutes apart, the last within 30 minutes', () => {
    expect(isPossibleCamp(gang(4, camp), NOW)).toBe(true);
    expect(isPossibleCamp(gang(4, { ...camp, kills: 1 }), NOW)).toBe(false);
    expect(isPossibleCamp(gang(4, { ...camp, firstMs: camp.firstMs - 1 }), NOW)).toBe(false);
    expect(
      isPossibleCamp(gang(4, { ...camp, firstMs: 60 * MINUTE, lastMs: camp.lastMs + 1 }), NOW),
    ).toBe(false);
  });

  it('gives the pilots of the largest camp in each system', () => {
    const camps = findPossibleCamps(SYSTEMS, [gang(3, camp), gang(7, camp), gang(20)], NOW);
    expect([...camps]).toEqual([['1', 7]]);
  });
});
