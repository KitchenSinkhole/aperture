import { describe, expect, it } from 'vitest';

import { ACTIVITY_GRID_HOURS, gridIndex } from '@/lib/map/activityGrid';
import {
  busiestHours,
  computePrimeTimeHeat,
  hasEnoughKills,
  weeklyHeat,
} from '@/lib/map/primeTimeHeat';
import type { ActivityGrid, MapSystemActivity, MapSystemNode } from '@/types';

const SATURDAY = 6;
const WEEKDAYS = [1, 2, 3, 4, 5];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** A grid with the given kills at `[weekday, hour, kills]`, and none elsewhere. */
function grid(...entries: [weekday: number, hour: number, kills: number][]): ActivityGrid {
  const hours = new Array<number>(ACTIVITY_GRID_HOURS).fill(0);
  for (const [weekday, hour, kills] of entries) hours[gridIndex(weekday, hour)] = kills;
  return hours;
}

const everyDay = (hours: number[], kills: number) =>
  grid(...ALL_DAYS.flatMap((day) => hours.map((h) => [day, h, kills] as [number, number, number])));

describe('weeklyHeat', () => {
  it('ranks a modest count on five weekdays above one burst of 13 kills', () => {
    const heat = weeklyHeat(
      grid([SATURDAY, 3, 13], ...WEEKDAYS.map((day) => [day, 19, 3] as [number, number, number])),
    );
    for (const day of WEEKDAYS) {
      expect(heat[gridIndex(day, 19)]).toBeGreaterThan(heat[gridIndex(SATURDAY, 3)]!);
    }
    expect(heat[gridIndex(SATURDAY, 3)]).toBeGreaterThan(0);
  });

  it('smooths from Saturday 23:00 into Sunday 00:00 and back', () => {
    const late = weeklyHeat(grid([SATURDAY, 23, 10]));
    expect(late[gridIndex(0, 0)]).toBeGreaterThan(late[gridIndex(1, 0)]!);
    expect(late[gridIndex(0, 0)]).toBeCloseTo(late[gridIndex(SATURDAY, 22)]!);

    const early = weeklyHeat(grid([0, 0, 10]));
    expect(early[gridIndex(SATURDAY, 23)]).toBeGreaterThan(early[gridIndex(5, 23)]!);
    expect(early[gridIndex(SATURDAY, 23)]).toBeCloseTo(early[gridIndex(0, 1)]!);
  });

  it("is relative to the grid's own peak", () => {
    const quiet = weeklyHeat(everyDay([19, 20], 5));
    const busy = weeklyHeat(everyDay([19, 20], 500));
    expect(Math.max(...quiet)).toBe(1);
    expect(Math.max(...busy)).toBe(1);
    expect(busy[gridIndex(2, 8)]).toBe(0);
  });

  it('keeps a quiet hour well below the peak in a grid with many kills', () => {
    const hours = everyDay([19, 20, 21], 300).map((kills) => kills || 20);
    expect(weeklyHeat(hours)[gridIndex(3, 8)]).toBeLessThan(0.15);
  });

  it('is all zeros without kills', () => {
    expect(weeklyHeat(grid())).toEqual(grid());
  });
});

describe('hasEnoughKills', () => {
  it('needs 30 kills', () => {
    expect(hasEnoughKills(everyDay([19], 5))).toBe(true);
    expect(hasEnoughKills(everyDay([18, 19, 20, 21], 1))).toBe(false);
    const thirty = everyDay([18, 19, 20, 21], 1);
    thirty[0] = 2;
    expect(hasEnoughKills(thirty)).toBe(true);
  });

  it('is not met by one fight, however large', () => {
    expect(hasEnoughKills(grid([2, 19, 400], [2, 20, 300], [2, 21, 100]))).toBe(false);
  });
});

describe('computePrimeTimeHeat', () => {
  const SYSTEMS = [
    { id: '1', systemId: 100 },
    { id: '2', systemId: 200 },
    { id: '3', systemId: 300 },
  ] as unknown as MapSystemNode[];
  const ready = (systemId: number, hours: ActivityGrid): MapSystemActivity => ({
    systemId,
    status: 'ready',
    grid: hours,
    corporations: [],
  });

  it('gives heat at the weekday and hour asked for', () => {
    const activity = [
      ready(100, everyDay([19], 10)),
      ready(200, grid(...WEEKDAYS.map((day) => [day, 19, 10] as [number, number, number]))),
      ready(999, everyDay([19], 10)),
    ];
    const weekday = computePrimeTimeHeat(SYSTEMS, activity, 3, 19);
    expect([...weekday]).toEqual([
      ['1', 1],
      ['2', 1],
    ]);
    const sunday = computePrimeTimeHeat(SYSTEMS, activity, 0, 19);
    expect(sunday.get('1')).toBe(1);
    expect(sunday.get('2')).toBeLessThan(1);
    expect(computePrimeTimeHeat(SYSTEMS, activity, 3, 8)).toEqual(new Map());
  });

  it('gives none to systems with too few kills or not fetched yet', () => {
    const activity: MapSystemActivity[] = [
      { systemId: 100, status: 'tooFewKills' },
      { systemId: 200, status: 'notFetched' },
    ];
    expect(computePrimeTimeHeat(SYSTEMS, activity, 3, 19)).toEqual(new Map());
  });
});

describe('busiestHours', () => {
  it('finds the four busiest hours of the day', () => {
    expect(busiestHours(everyDay([18, 19, 20, 21], 10))).toEqual({ from: 18, to: 22 });
  });

  it('can span midnight, or end at it', () => {
    expect(busiestHours(everyDay([22, 23, 0, 1], 10))).toEqual({ from: 22, to: 2 });
    expect(busiestHours(everyDay([20, 21, 22, 23], 10))).toEqual({ from: 20, to: 0 });
  });

  it('is not moved by one large fight', () => {
    const hours = everyDay([18, 19, 20, 21], 3);
    hours[gridIndex(2, 7)] = 500;
    expect(busiestHours(hours)).toEqual({ from: 18, to: 22 });
  });
});
