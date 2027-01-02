import type { HeatSpot, HeatmapKind } from '@/types';
import { NODE_HEIGHT, NODE_WIDTH } from './placement';

// Geometry, colour and keys shared by the map heatmaps.

type PositionedNode = {
  id: string;
  type?: string;
  position: { x: number; y: number };
  measured?: { width?: number; height?: number };
};

/** A spot at the centre of each system node that has heat. */
export function heatSpots(nodes: PositionedNode[], heat: Map<string, number>): HeatSpot[] {
  const spots: HeatSpot[] = [];
  for (const node of nodes) {
    const value = node.type === 'system' ? heat.get(node.id) : undefined;
    if (value === undefined) continue;
    spots.push({
      id: node.id,
      x: node.position.x + (node.measured?.width ?? NODE_WIDTH) / 2,
      y: node.position.y + (node.measured?.height ?? NODE_HEIGHT) / 2,
      heat: value,
    });
  }
  return spots;
}

/** Changes only when the set of solar systems on the map does, whatever their order. */
export function solarSystemsKey(systems: { systemId: number }[]): string {
  return systems
    .map((s) => s.systemId)
    .sort((a, b) => a - b)
    .join();
}

type Hsl = [hue: number, saturation: number, lightness: number];

/**
 * How each heatmap is named and coloured. `ramp` runs from weakest to strongest.
 * `opacity` is the outermost band's fill; each hotter band compounds it once more.
 * Darker hues need more of it to read as strongly on the dark canvas.
 */
export const HEATMAPS: Record<
  HeatmapKind,
  { label: string; lowLabel: string; highLabel: string; ramp: [Hsl, Hsl]; opacity: number }
> = {
  scanNeed: {
    label: 'Unscanned signatures',
    lowLabel: 'Some',
    highLabel: 'Unscanned',
    opacity: 0.06,
    ramp: [
      [45, 95, 52],
      [0, 95, 52],
    ],
  },
  gas: {
    label: 'Gas sites',
    lowLabel: '1',
    highLabel: '4+',
    opacity: 0.1,
    ramp: [
      [255, 90, 75],
      [285, 90, 55],
    ],
  },
  ore: {
    label: 'Ore sites',
    lowLabel: '1',
    highLabel: '4+',
    opacity: 0.1,
    ramp: [
      [30, 6, 66],
      [26, 62, 46],
    ],
  },
  kills: {
    label: 'Kills, last hour',
    lowLabel: '1',
    highLabel: '10+',
    opacity: 0.08,
    ramp: [
      [320, 85, 68],
      [348, 95, 48],
    ],
  },
  latestKills: {
    label: 'Latest kills',
    lowLabel: '6h ago',
    highLabel: 'Now',
    opacity: 0.09,
    ramp: [
      [215, 55, 48],
      [180, 100, 68],
    ],
  },
  iskDestroyed: {
    label: 'ISK destroyed, last 24h',
    lowLabel: '≤10M',
    highLabel: '10B+',
    opacity: 0.09,
    ramp: [
      [155, 60, 34],
      [90, 95, 62],
    ],
  },
  danger: {
    label: 'Danger, last 2h',
    lowLabel: 'Solo',
    highLabel: '15+ pilots',
    opacity: 0.08,
    ramp: [
      [36, 80, 60],
      [50, 100, 86],
    ],
  },
  hunting: {
    label: 'Hunting grounds',
    lowLabel: 'Few NPC kills',
    highLabel: 'Many',
    opacity: 0.1,
    ramp: [
      [160, 95, 85],
      [190, 95, 45],
    ],
  },
  primeTime: {
    label: 'Prime time',
    lowLabel: 'Quiet',
    highLabel: 'Usual peak',
    opacity: 0.18,
    ramp: [
      [235, 60, 30],
      [265, 60, 60],
    ],
  },
};

/** The viewer's opacity setting, from 0 (invisible) to 1 (opaque), at which `opacity` applies as is. */
export const DEFAULT_HEAT_STRENGTH = 0.5;

/** An opacity under that setting: faded out below the default, filled in towards opaque above it. */
export function withStrength(opacity: number, strength: number): number {
  const t = Math.min(1, Math.max(0, strength)) / DEFAULT_HEAT_STRENGTH;
  return t <= 1 ? opacity * t : opacity + (1 - opacity) * (t - 1);
}

/** The colour of a heatmap's ramp at `heat`, from 0 (weakest) to 1 (strongest). */
export function heatColor(kind: HeatmapKind, heat: number): string {
  const t = Math.min(1, Math.max(0, heat));
  const [from, to] = HEATMAPS[kind].ramp;
  const [h, s, l] = from.map((value, i) => Math.round(value + (to[i]! - value) * t));
  return `hsl(${h} ${s}% ${l}%)`;
}
