import { describe, expect, it } from 'vitest';

import { HEAT_LEVELS } from '@/lib/map/heatField';
import { HUNTING_HEAT_PEAK, computeHuntingHeat, pickHuntingTargets } from '@/lib/map/huntingHeat';
import type { HuntingTarget, MapSystemHunting, MapSystemNode } from '@/types';

const SYSTEMS = [
  { id: '1', systemId: 100, name: 'Tama', alias: null },
  { id: '2', systemId: 200, name: 'Nourvukaiken', alias: 'High exit' },
] as unknown as MapSystemNode[];

const target = (
  systemId: number,
  jumps: number,
  npcKills: number,
  score = npcKills * (1 - jumps / 6),
): HuntingTarget => ({ systemId, systemName: `System ${systemId}`, jumps, npcKills, score });

const around = (systemId: number, ...targets: HuntingTarget[]): MapSystemHunting => ({
  systemId,
  score: targets.reduce((sum, t) => sum + t.score, 0),
  targets,
});

describe('computeHuntingHeat', () => {
  const heatAt = (score: number) =>
    computeHuntingHeat(SYSTEMS, [{ systemId: 100, score, targets: [] }]).get('1');

  it('rises with the score up to the peak', () => {
    const heats = [1, 150, 600, 1_000, HUNTING_HEAT_PEAK].map((score) => heatAt(score)!);
    expect(heats).toEqual([...heats].sort((a, b) => a - b));
    expect(new Set(heats).size).toBe(5);
    expect(heats.at(-1)).toBe(1);
    expect(heatAt(HUNTING_HEAT_PEAK * 5)).toBe(1);
  });

  it('shows a faint zone at the bottom and a middling one at a quarter of the peak', () => {
    expect(heatAt(1)!).toBeGreaterThan(HEAT_LEVELS[0]!);
    expect(heatAt(1)!).toBeLessThan(HEAT_LEVELS[1]!);
    expect(heatAt(HUNTING_HEAT_PEAK / 4)).toBeCloseTo(0.575);
  });

  it('leaves out systems with nothing to hunt and systems without data', () => {
    expect(computeHuntingHeat(SYSTEMS, [around(100)]).size).toBe(0);
    expect(computeHuntingHeat(SYSTEMS, []).size).toBe(0);
  });
});

describe('pickHuntingTargets', () => {
  const picked = (...hunting: MapSystemHunting[]) =>
    pickHuntingTargets(SYSTEMS, hunting).map((p) => [p.systemId, p.jumps, p.exitName]);

  it('takes the best three of the whole map by score, not by kills', () => {
    expect(
      picked(
        around(100, target(1, 0, 300), target(2, 5, 900)),
        around(200, target(3, 1, 600), target(4, 2, 300)),
      ),
    ).toEqual([
      [3, 1, 'High exit'],
      [1, 0, 'Tama'],
      [4, 2, 'High exit'],
    ]);
  });

  it('lists a target near two exits once, at its nearer exit', () => {
    const near = around(200, target(1, 1, 300));
    const far = around(100, target(1, 4, 300));
    expect(picked(near, far)).toEqual([[1, 1, 'High exit']]);
    expect(picked(far, near)).toEqual([[1, 1, 'High exit']]);
  });

  it('ignores an exit that is no longer on the map', () => {
    expect(picked(around(999, target(1, 1, 300)))).toEqual([]);
  });
});
