import { describe, expect, it } from 'vitest';

import {
  CAMP_PICKS,
  computeDangerHeat,
  findPossibleCamps,
  pickCamps,
} from '@/lib/map/dangerHeat';
import { HEAT_LEVELS } from '@/lib/map/heatField';
import type { MapCamp, MapGang, MapSystemNode } from '@/types';

const NOW = Date.parse('2026-05-01T12:00:00Z');
const MINUTE = 60_000;
const SYSTEMS = [
  { id: '1', systemId: 100, name: 'Tama', alias: null },
  { id: '2', systemId: 200, name: 'Amamake', alias: ' Home ' },
] as unknown as MapSystemNode[];

const gang = (
  pilots: number,
  { lastMs = 0, systemId = 100, camps = [] as MapCamp[] } = {},
): MapGang => ({
  systemId,
  pilots,
  lastAt: new Date(NOW - lastMs).toISOString(),
  camps,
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

  it('keeps a lone pilot below a fleet, however old', () => {
    const solo = heatOf(gang(1))!;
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
  const camp = (gate: string, pilots: number, lastMs = 0): MapCamp => ({
    gate,
    pilots,
    lastAt: new Date(NOW - lastMs).toISOString(),
  });
  const holding = (...camps: MapCamp[]) => gang(20, { camps });

  it('keeps a camp until 30 minutes after the last kill on its gate', () => {
    for (const [lastMs, stands] of [
      [30 * MINUTE, true],
      [30 * MINUTE + 1, false],
    ] as const) {
      const gangs = [holding(camp('Nourvukaiken', 4, lastMs))];
      expect(findPossibleCamps(SYSTEMS, gangs, NOW).size).toBe(stands ? 1 : 0);
      expect(pickCamps(SYSTEMS, gangs, NOW)).toHaveLength(stands ? 1 : 0);
    }
  });

  it('gives the pilots of the largest camp in each system, not of the gang', () => {
    const gangs = [
      holding(camp('Nourvukaiken', 3), camp('Sujarento', 7), camp('Kedama', 9, 40 * MINUTE)),
      holding(camp('Nourvukaiken', 5)),
      gang(40),
    ];
    expect([...findPossibleCamps(SYSTEMS, gangs, NOW)]).toEqual([['1', 7]]);
  });

  it('lists every camp on the map with its system and gate, largest and then latest first', () => {
    const gangs = [
      holding(camp('Nourvukaiken', 3, 9 * MINUTE), camp('Sujarento', 7)),
      gang(20, { systemId: 200, camps: [camp('Osoggur', 3, MINUTE)] }),
      gang(20, { systemId: 300, camps: [camp('Jita', 50)] }),
    ];
    expect(pickCamps(SYSTEMS, gangs, NOW)).toEqual([
      { systemName: 'Tama', gate: 'Sujarento', pilots: 7 },
      { systemName: 'Home', gate: 'Osoggur', pilots: 3 },
      { systemName: 'Tama', gate: 'Nourvukaiken', pilots: 3 },
    ]);
  });

  it('lists no more than the five largest', () => {
    const camps = [4, 9, 2, 8, 6, 7, 3].map((pilots) => camp(`Gate ${pilots}`, pilots));
    const picks = pickCamps(SYSTEMS, [holding(...camps)], NOW);
    expect(CAMP_PICKS).toBe(5);
    expect(picks.map((pick) => pick.pilots)).toEqual([9, 8, 7, 6, 4]);
  });
});
