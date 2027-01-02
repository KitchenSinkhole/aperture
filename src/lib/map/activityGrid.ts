export const ACTIVITY_GRID_HOURS = 7 * 24;

/** Kills in each hour of the EVE week, `ACTIVITY_GRID_HOURS` long and ordered by `gridIndex`. */
export type ActivityGrid = number[];

/** Where an hour sits in a grid: Sunday (weekday 0) 00:00 EVE comes first. */
export function gridIndex(weekday: number, hour: number): number {
  return weekday * 24 + hour;
}
