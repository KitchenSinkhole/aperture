import { describe, expect, it } from 'vitest';

import { HEAT_LEVELS, buildHeatZones } from '@/lib/map/heatField';
import type { HeatSpot, HeatZone } from '@/types';

const spot = (x: number, heat: number, id = String(x)): HeatSpot => ({ id, x, y: 0, heat });

const rings = (zone: HeatZone) =>
  zone.path
    .split('Z')
    .filter(Boolean)
    .map((ring) =>
      ring
        .slice(1)
        .split('L')
        .map((p) => p.split(',').map(Number) as [number, number]),
    );

/** Even-odd point-in-polygon over every ring of a zone. */
function covers(zone: HeatZone, x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings(zone)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

const levels = (spots: HeatSpot[]) => buildHeatZones(spots).map((z) => z.level);

describe('buildHeatZones', () => {
  it('has no zones without sources', () => {
    expect(buildHeatZones([])).toEqual([]);
  });

  it('outlines each level a source reaches, coolest first', () => {
    expect(levels([spot(0, 1)])).toEqual(HEAT_LEVELS);
    expect(levels([spot(0, 0.3)])).toEqual(HEAT_LEVELS.filter((l) => l < 0.3));
  });

  it('gives each site count its own hottest level', () => {
    const hottest = [0.25, 0.5, 0.75, 1].map((heat) => levels([spot(0, heat)]).at(-1));
    expect(hottest).toEqual(HEAT_LEVELS.slice(1));
  });

  it('keeps its precision at the centre of a source', () => {
    expect(levels([spot(0, 0.808)])).toEqual(HEAT_LEVELS);
  });

  it('centres a zone on its source and nests hotter zones inside cooler ones', () => {
    const zones = buildHeatZones([{ id: 'a', x: 500, y: -300, heat: 1 }]);
    for (const zone of zones) expect(covers(zone, 500, -300)).toBe(true);
    expect(covers(zones[0]!, 620, -300)).toBe(true);
    expect(covers(zones.at(-1)!, 620, -300)).toBe(false);
  });

  it('keeps distant sources separate and fuses close ones', () => {
    expect(rings(buildHeatZones([spot(0, 1), spot(900, 1)])[0]!)).toHaveLength(2);
    expect(rings(buildHeatZones([spot(0, 1), spot(260, 1)])[0]!)).toHaveLength(1);
  });

  it('bulges into a bridge that neither source covers alone', () => {
    const alone = buildHeatZones([spot(0, 0.5)])[0]!;
    expect(covers(alone, 124, 0)).toBe(false);
    const pair = buildHeatZones([spot(0, 0.5), spot(248, 0.5)])[0]!;
    expect(covers(pair, 124, 0)).toBe(true);
  });

  it('never lets mild neighbours add up to a hotter level', () => {
    const crowd = Array.from({ length: 6 }, (_, i) => spot(i * 15, 0.3, String(i)));
    expect(levels(crowd)).toEqual(HEAT_LEVELS.filter((l) => l < 0.3));
  });

  it('never lets neighbours add up to the level their heat sits on', () => {
    for (const heat of [0.2, 0.5]) {
      expect(levels([spot(0, heat), spot(120, heat)])).toEqual(
        HEAT_LEVELS.filter((l) => l < heat),
      );
    }
  });

  it('outlines the same levels when sampled coarsely', () => {
    const spots = [spot(0, 1), spot(260, 0.5)];
    expect(buildHeatZones(spots, { coarse: true }).map((z) => z.level)).toEqual(levels(spots));
  });

  it('still outlines sources spread over a very large map', () => {
    expect(
      rings(buildHeatZones([spot(0, 1), { id: 'far', x: 20000, y: 12000, heat: 1 }])[0]!),
    ).toHaveLength(2);
  });
});
