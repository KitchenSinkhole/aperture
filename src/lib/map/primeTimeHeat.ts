import type { ActivityGrid, MapSystemActivity, MapSystemNode } from '@/types';
import { gridIndex } from './activityGrid';

// Pure scoring for the prime time heatmap.

const DAY_HOURS = 24;

/** Fewer kills than this in the week, counted as `hasEnoughKills` does, say nothing. */
const MIN_KILLS = 30;
/** One hour of the week counts for at most this many of them, so that a single fight cannot reach the minimum. */
const MAX_KILLS_PER_HOUR = 5;
/** How much of each neighbouring hour goes into an hour's score. */
const NEIGHBOUR_SHARE = 0.25;
/**
 * How much of an hour's score is the all-week average for that time of day. High,
 * because the grid holds only about 13 of each weekday.
 */
const ALL_WEEK_SHARE = 0.7;

/** Whether a grid has enough kills, in enough different hours, to show a habit. */
export function hasEnoughKills(grid: ActivityGrid): boolean {
  const counted = grid.reduce((total, kills) => total + Math.min(kills, MAX_KILLS_PER_HOUR), 0);
  return counted >= MIN_KILLS;
}

/** Log-compressed kills, smoothed over the neighbouring hours around the whole week. */
function smoothed(grid: ActivityGrid): number[] {
  const logs = grid.map((kills) => Math.log1p(kills));
  return logs.map((own, i) => {
    const before = logs.at(i - 1)!;
    const after = logs[(i + 1) % logs.length]!;
    return own + NEIGHBOUR_SHARE * (before + after - 2 * own);
  });
}

/** The average over the seven weekdays for each hour of the day. */
function averageDay(hours: number[]): number[] {
  const average = new Array<number>(DAY_HOURS).fill(0);
  hours.forEach((value, i) => (average[i % DAY_HOURS]! += value / (hours.length / DAY_HOURS)));
  return average;
}

/**
 * Heat in [0, 1] for each hour of the week, relative to the grid's own busiest
 * one. The blend is turned back from logarithms into kills, which keeps quiet
 * hours apart from busy ones in grids with many kills.
 */
export function weeklyHeat(grid: ActivityGrid): number[] {
  const hours = smoothed(grid);
  const average = averageDay(hours);
  const usualKills = hours.map((value, i) =>
    Math.expm1(value + ALL_WEEK_SHARE * (average[i % DAY_HOURS]! - value)),
  );
  const peak = Math.max(...usualKills);
  return usualKills.map((kills) => (peak > 0 ? kills / peak : 0));
}

/**
 * Heat per `ap_map_system.id` at one hour of the EVE week. Systems without a
 * grid, and those with no kills around that time of day, are absent.
 */
export function computePrimeTimeHeat(
  systems: MapSystemNode[],
  activity: MapSystemActivity[],
  weekday: number,
  hour: number,
): Map<string, number> {
  const bySystem = new Map<number, number>();
  for (const row of activity) {
    if (row.status !== 'ready') continue;
    bySystem.set(row.systemId, weeklyHeat(row.grid)[gridIndex(weekday, hour)]!);
  }
  const heat = new Map<string, number>();
  for (const system of systems) {
    const value = bySystem.get(system.systemId) ?? 0;
    if (value > 0) heat.set(system.id, value);
  }
  return heat;
}

const BUSIEST_HOURS = 4;

/**
 * The four hours in a row that are usually busiest over all weekdays, as EVE hours
 * of the day. `to` is the hour they end at, and is below `from` across midnight.
 */
export function busiestHours(grid: ActivityGrid): { from: number; to: number } {
  const average = averageDay(smoothed(grid));
  let from = 0;
  let most = -1;
  for (let start = 0; start < DAY_HOURS; start++) {
    let total = 0;
    for (let i = 0; i < BUSIEST_HOURS; i++) total += average[(start + i) % DAY_HOURS]!;
    if (total > most) {
      most = total;
      from = start;
    }
  }
  return { from, to: (from + BUSIEST_HOURS) % DAY_HOURS };
}
