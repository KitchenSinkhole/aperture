import { describe, expect, it } from 'vitest';

import { computeSiteHeat } from '@/lib/map/siteHeat';
import type { MapSignature } from '@/types';

const sigs = (mapSystemId: string, groupKey: string | null, count: number) =>
  Array.from({ length: count }, () => ({ mapSystemId, groupKey }) as unknown as MapSignature);

describe('computeSiteHeat', () => {
  it.each([
    [1, 0.25],
    [2, 0.5],
    [3, 0.75],
    [4, 1],
    [9, 1],
  ])('gives %i sites a heat of %d', (count, heat) => {
    expect(computeSiteHeat(sigs('1', 'gas', count), 'gas').get('1')).toBe(heat);
  });

  it('leaves out systems with none of that group', () => {
    const all = [...sigs('1', 'ore', 2), ...sigs('2', null, 3), ...sigs('3', 'relic', 1)];
    expect(computeSiteHeat(all, 'gas').size).toBe(0);
    expect([...computeSiteHeat(all, 'ore').keys()]).toEqual(['1']);
  });

  it('counts each system and group separately', () => {
    const all = [...sigs('1', 'gas', 1), ...sigs('1', 'ore', 4), ...sigs('2', 'gas', 3)];
    expect([...computeSiteHeat(all, 'gas')]).toEqual([
      ['1', 0.25],
      ['2', 0.75],
    ]);
  });
});
