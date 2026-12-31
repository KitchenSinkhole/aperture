import { contours } from 'd3-contour';

import type { HeatSpot, HeatZone, HeatmapKind } from '@/types';
import { DEFAULT_HEAT_STRENGTH, HEATMAPS, heatColor, withStrength } from './heatmap';

// Turns heat sources into nested zones. Every source feeds one shared field, so
// zones bulge towards each other and fuse as their sources close in.

/** The heat levels a zone outline is drawn at, coolest first. */
export const HEAT_LEVELS = [0.07, 0.2, 0.35, 0.5, 0.8];

/** A zone's colour, spreading the levels across the heatmap's whole ramp. */
export function zoneColor(kind: HeatmapKind, level: number): string {
  const first = HEAT_LEVELS[0]!;
  return heatColor(kind, (level - first) / (HEAT_LEVELS.at(-1)! - first));
}

/**
 * How opaque the band from one level to the next is: each step in adds the
 * heatmap's `opacity` on top of the steps outside it.
 */
export function zoneOpacity(
  kind: HeatmapKind,
  level: number,
  strength = DEFAULT_HEAT_STRENGTH,
): number {
  const own = 1 - (1 - HEATMAPS[kind].opacity) ** (HEAT_LEVELS.indexOf(level) + 1);
  return withStrength(own, strength);
}

/** How far one source reaches, in flow units. Wider than tall, like a system node. */
const REACH_X = 150;
const REACH_Y = 95;
/** The shape of that reach: 2 is an ellipse, and higher values square off its corners. */
const SQUARENESS = 3.5;
/** Field sampling step, coarsened on large maps to bound the number of samples. */
const MIN_CELL = 10;
const MAX_CELLS = 120_000;
/** How much coarser, each way, a coarse field is sampled than a full one. */
const COARSE_CELL_SCALE = 2;
/** How far below its hottest source a point's heat is held. */
const BELOW_PEAK = 1e-9;

type Field = {
  values: number[];
  columns: number;
  rows: number;
  cell: number;
  originX: number;
  originY: number;
};

// How strongly a source is felt against `reach`, its superellipse distance: 0 at
// the centre, 1 at the edge. Tabulated because it is read for every sample, and
// indexed by the root of `reach`, which stays accurate near the centre.
const FALLOFF_STEPS = 4096;
const FALLOFF = Float64Array.from(
  { length: FALLOFF_STEPS + 1 },
  (_, i) => (1 - (i / FALLOFF_STEPS) ** (4 / SQUARENESS)) ** 2,
);

// Overlapping sources add up, which is what bridges them, but a point stays just
// below the hottest source reaching it: mild neighbours spread, not intensify,
// and a source whose heat sits exactly on a level never reaches that level.
function sampleField(spots: HeatSpot[], coarse: boolean): Field {
  const xs = spots.map((s) => s.x);
  const ys = spots.map((s) => s.y);
  const originX = Math.min(...xs) - REACH_X;
  const originY = Math.min(...ys) - REACH_Y;
  const width = Math.max(...xs) + REACH_X - originX;
  const height = Math.max(...ys) + REACH_Y - originY;
  const cell =
    Math.max(MIN_CELL, Math.sqrt((width * height) / MAX_CELLS)) *
    (coarse ? COARSE_CELL_SCALE : 1);
  const columns = Math.ceil(width / cell) + 1;
  const rows = Math.ceil(height / cell) + 1;
  const sum = new Float64Array(columns * rows);
  const peak = new Float64Array(columns * rows);

  for (const spot of spots) {
    const firstColumn = Math.max(0, Math.floor((spot.x - REACH_X - originX) / cell));
    const lastColumn = Math.min(columns - 1, Math.ceil((spot.x + REACH_X - originX) / cell));
    const firstRow = Math.max(0, Math.floor((spot.y - REACH_Y - originY) / cell));
    const lastRow = Math.min(rows - 1, Math.ceil((spot.y + REACH_Y - originY) / cell));
    // Each axis's share of the reach, worked out once per column.
    const across = new Float64Array(lastColumn - firstColumn + 1).map(
      (_, i) => Math.abs((originX + (firstColumn + i) * cell - spot.x) / REACH_X) ** SQUARENESS,
    );
    for (let row = firstRow; row <= lastRow; row++) {
      const down = Math.abs((originY + row * cell - spot.y) / REACH_Y) ** SQUARENESS;
      for (let column = firstColumn; column <= lastColumn; column++) {
        const reach = across[column - firstColumn]! + down;
        if (reach >= 1) continue;
        const i = row * columns + column;
        sum[i]! += spot.heat * FALLOFF[Math.round(Math.sqrt(reach) * FALLOFF_STEPS)]!;
        peak[i] = Math.max(peak[i]!, spot.heat);
      }
    }
  }

  const values = new Array<number>(sum.length);
  for (let i = 0; i < sum.length; i++) values[i] = Math.min(sum[i]!, peak[i]! - BELOW_PEAK);
  return { values, columns, rows, cell, originX, originY };
}

/**
 * The zones for a set of heat sources, coolest first; levels nothing reaches are
 * absent. `coarse` samples a cheaper, blockier field.
 */
export function buildHeatZones(
  spots: HeatSpot[],
  { coarse = false }: { coarse?: boolean } = {},
): HeatZone[] {
  if (spots.length === 0) return [];
  const { values, columns, rows, cell, originX, originY } = sampleField(spots, coarse);
  // d3 places sample (i, j) at (i + 0.5, j + 0.5).
  const tenth = (v: number) => Math.round(v * 10) / 10;
  const point = ([x, y]: number[]) =>
    `${tenth(originX + (x! - 0.5) * cell)},${tenth(originY + (y! - 0.5) * cell)}`;

  return contours()
    .size([columns, rows])
    .thresholds(HEAT_LEVELS)(values)
    .filter((shape) => shape.coordinates.length > 0)
    .map((shape) => ({
      level: shape.value,
      path: shape.coordinates
        .flatMap((polygon) => polygon.map((ring) => `M${ring.map(point).join('L')}Z`))
        .join(''),
    }));
}
