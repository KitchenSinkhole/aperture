import { describe, expect, it } from 'vitest';
import { buildGateAdjacency } from '@/lib/map/gateGraph';
import { scoreHunting, type HourlyNpcKills } from '@/lib/map/hunting';

// A line of gates, 1 - 2 - ... - 8, with a spur from 2 to 9.
const ADJ = buildGateAdjacency([
  ...Array.from({ length: 7 }, (_, i) => ({ from: i + 1, to: i + 2 })),
  { from: 2, to: 9 },
]);

const prey = (kills: Record<number, number>, highsec: number[] = []): HourlyNpcKills =>
  new Map(
    Object.entries(kills).map(([id, npcKills]) => [
      Number(id),
      {
        systemName: `System ${id}`,
        security: highsec.includes(Number(id)) ? 'H' : '0.0',
        npcKills,
      },
    ]),
  );

const ids = (systemId: number, kills: Record<number, number>) =>
  scoreHunting(systemId, ADJ, prey(kills)).targets.map((t) => t.systemId);

describe('scoreHunting', () => {
  it('counts a nearer target for more than an equal one further away', () => {
    const near = scoreHunting(1, ADJ, prey({ 2: 100 }));
    const far = scoreHunting(1, ADJ, prey({ 4: 100 }));
    expect(near.score).toBeGreaterThan(far.score);
    expect(far.score).toBeGreaterThan(0);
    expect(ids(1, { 4: 100, 2: 100 })).toEqual([2, 4]);
  });

  it('counts a target at five jumps and none beyond', () => {
    expect(scoreHunting(1, ADJ, prey({ 6: 600 }))).toEqual({
      systemId: 1,
      score: expect.closeTo(100),
      targets: [
        { systemId: 6, systemName: 'System 6', jumps: 5, npcKills: 600, score: expect.closeTo(100) },
      ],
    });
    expect(scoreHunting(1, ADJ, prey({ 7: 600 }))).toEqual({ systemId: 1, score: 0, targets: [] });
  });

  it('counts the kills in the exit itself in full', () => {
    expect(scoreHunting(3, ADJ, prey({ 3: 80 })).score).toBe(80);
  });

  it('travels through highsec without counting it, also from a highsec exit', () => {
    const kills = prey({ 1: 5000, 2: 5000, 3: 90 }, [1, 2]);
    const { score, targets } = scoreHunting(1, ADJ, kills);
    expect(targets.map((target) => target.systemId)).toEqual([3]);
    expect(score).toBeCloseTo(60);
  });

  it('counts a target near two exits for both', () => {
    const shared = prey({ 3: 90 });
    const scores = [1, 4].map((exit) => scoreHunting(exit, ADJ, shared));
    expect(scores.map((s) => s.targets.map((t) => [t.systemId, t.jumps]))).toEqual([
      [[3, 2]],
      [[3, 1]],
    ]);
    expect(scores.map((s) => s.score)).toEqual([expect.closeTo(60), expect.closeTo(75)]);
  });

  it('names the three best targets but scores them all', () => {
    const all = scoreHunting(1, ADJ, prey({ 1: 10, 2: 120, 3: 30, 9: 300 }));
    expect(all.targets.map((t) => t.systemId)).toEqual([9, 2, 3]);
    expect(all.score).toBeCloseTo(10 + 100 + 20 + 200);
  });
});
