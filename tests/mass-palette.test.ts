import { describe, expect, it } from 'vitest';
import { connectionStyle } from '@/components/map/styling';

const wh = (massStatus: 'fresh' | 'reduced' | 'critical') =>
  ({ scope: 'wh', massStatus, jumpMassClass: null, eolStage: 'none', eolSource: null }) as const;

describe('connectionStyle mass palette', () => {
  it('defaults to the standard palette', () => {
    expect(connectionStyle(wh('fresh')).stroke).toBe(connectionStyle(wh('fresh'), 'standard').stroke);
  });

  it('gives each mass state a different colour in both palettes', () => {
    for (const palette of ['standard', 'colourblind'] as const) {
      const strokes = (['fresh', 'reduced', 'critical'] as const).map(
        (m) => connectionStyle(wh(m), palette).stroke,
      );
      expect(new Set(strokes).size).toBe(3);
    }
  });

  it('recolours wormholes but leaves other scopes alone', () => {
    expect(connectionStyle(wh('fresh'), 'colourblind').stroke).not.toBe(
      connectionStyle(wh('fresh'), 'standard').stroke,
    );
    const gate = {
      scope: 'stargate',
      massStatus: 'fresh',
      jumpMassClass: null,
      eolStage: 'none',
      eolSource: null,
    } as const;
    expect(connectionStyle(gate, 'colourblind').stroke).toBe(connectionStyle(gate, 'standard').stroke);
  });
});
