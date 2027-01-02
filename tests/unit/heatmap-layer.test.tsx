import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ReactFlow, type Node } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeatmapLayer } from '@/components/map/HeatmapLayer';
import * as heatField from '@/lib/map/heatField';
import type { Envelope } from '@/lib/realtime/protocol';
import { useDanger } from '@/components/map/useDanger';
import type { HeatmapKind, MapHunting, MapSignature, MapSystemNode } from '@/types';

const realtime = vi.hoisted(() => ({ listener: null as unknown as (env: unknown) => void }));
vi.mock('@/lib/realtime/useRealtime', () => ({
  useRealtimeEvents: (listener: (env: Envelope) => void) => {
    realtime.listener = listener as (env: unknown) => void;
  },
}));

const SYSTEMS = [
  { id: '1', systemId: 31000005, name: 'J123456', statics: [] },
] as unknown as MapSystemNode[];
const NO_SIGNATURES: MapSignature[] = [];

const nodeAt = (x: number): Node[] => [
  { id: '1', type: 'system', position: { x, y: 0 }, data: {} },
];

// Fed as on the canvas, where the danger heatmap's key reads the same answer.
function Layer(props: Omit<ComponentProps<typeof HeatmapLayer>, 'danger'>) {
  const danger = useDanger(props.mapId, props.systems, props.kind === 'danger');
  return <HeatmapLayer {...props} danger={danger} />;
}

describe('HeatmapLayer on a ReactFlow canvas', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const render = (
    nodes: Node[],
    signatures = NO_SIGNATURES,
    kind: HeatmapKind = 'scanNeed',
    hunting: MapHunting | null = null,
  ) =>
    act(async () => {
      root.render(
        <ReactFlow nodes={nodes} edges={[]}>
          <Layer
            kind={kind}
            mapId="7"
            systems={SYSTEMS}
            signatures={signatures}
            thresholdMinutes={60}
            hunting={hunting}
            primeTime={null}
            primeTimeAt={{ weekday: 0, hour: 0 }}
          />
        </ReactFlow>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  const zone = () =>
    container.querySelector('.react-flow__viewport-portal path[data-heat-level="0.07"]');
  /** Leftmost x of the outermost zone. */
  const leftEdge = () =>
    Math.min(
      ...Array.from(
        zone()!
          .getAttribute('d')!
          .matchAll(/[ML](-?[\d.]+),/g),
        (m) => Number(m[1]),
      ),
    );

  it('draws in the viewport and follows its system as it moves', async () => {
    await render(nodeAt(0));
    const before = leftEdge();
    await render(nodeAt(250));
    expect(leftEdge() - before).toBeCloseTo(250, 0);
  });

  it('reshapes only when a heat source changes', async () => {
    const build = vi.spyOn(heatField, 'buildHeatZones');
    const cold: Node = { id: '2', type: 'system', position: { x: 400, y: 0 }, data: {} };
    await render([...nodeAt(0), cold]);
    build.mockClear();
    await render([...nodeAt(0), { ...cold, position: { x: 600, y: 90 } }]);
    expect(build).not.toHaveBeenCalled();
    await render([...nodeAt(40), cold]);
    expect(build).toHaveBeenCalled();
    build.mockRestore();
  });

  it('samples coarsely only while a system with heat is dragged', async () => {
    const build = vi.spyOn(heatField, 'buildHeatZones');
    const cold: Node = { id: '2', type: 'system', position: { x: 400, y: 0 }, data: {} };
    await render([...nodeAt(0), cold]);
    build.mockClear();
    await render([...nodeAt(0), { ...cold, position: { x: 600, y: 0 }, dragging: true }]);
    expect(build).not.toHaveBeenCalled();
    await render([{ ...nodeAt(40)[0]!, dragging: true }, cold]);
    expect(build).toHaveBeenLastCalledWith(expect.anything(), { coarse: true });
    await render([...nodeAt(40), cold]);
    expect(build).toHaveBeenLastCalledWith(expect.anything(), { coarse: false });
    build.mockRestore();
  });

  it('cools when the system gets scanned', async () => {
    await render(nodeAt(0));
    expect(zone()).not.toBeNull();
    await render(nodeAt(0), [
      {
        mapSystemId: '1',
        groupKey: 'relic',
        updatedAt: new Date().toISOString(),
      } as unknown as MapSignature,
    ]);
    expect(zone()).toBeNull();
  });

  it('draws site heatmaps only where the sites are', async () => {
    await render(nodeAt(0), NO_SIGNATURES, 'gas');
    expect(zone()).toBeNull();
    const gas = [{ mapSystemId: '1', groupKey: 'gas' } as unknown as MapSignature];
    await render(nodeAt(0), gas, 'gas');
    expect(zone()).not.toBeNull();
    await render(nodeAt(0), gas, 'ore');
    expect(zone()).toBeNull();
  });

  const respondWith = (count: number) =>
    vi.fn(async () =>
      Response.json({
        ok: true,
        kills: Array.from({ length: count }, (_, i) => ({
          killmailId: String(i),
          systemId: 31000005,
          killedAt: new Date().toISOString(),
        })),
      }),
    );

  it('draws the kill heatmap from the fetched kills', async () => {
    const fetchMock = respondWith(1);
    vi.stubGlobal('fetch', fetchMock);
    await render(nodeAt(0), NO_SIGNATURES, 'kills');
    expect(fetchMock).toHaveBeenCalledWith('/api/map/7/recent-kills?view=hour', expect.anything());
    expect(zone()).not.toBeNull();
  });

  it('refetches once after a burst of live kills, ignoring pings and other maps', async () => {
    vi.stubGlobal('fetch', respondWith(0));
    await render(nodeAt(0), NO_SIGNATURES, 'kills');
    expect(zone()).toBeNull();

    const next = respondWith(2);
    vi.stubGlobal('fetch', next);
    const killmail = { killmailId: 1, shipTypeId: null, totalValue: null, href: 'x' };
    const notify = (load: object) =>
      realtime.listener({ task: 'systemNotification', load: { systemId: 31000005, ...load } });
    vi.useFakeTimers();
    try {
      await act(async () => {
        notify({ mapId: 7, kind: 'ping' });
        notify({ mapId: 8, kind: 'killmail', killmail });
        await vi.advanceTimersByTimeAsync(15_000);
      });
      expect(next).not.toHaveBeenCalled();
      await act(async () => {
        notify({ mapId: 7, kind: 'killmail', killmail });
        notify({ mapId: 7, kind: 'killmail', killmail });
        await vi.advanceTimersByTimeAsync(15_000);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(next).toHaveBeenCalledTimes(1);
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(zone()).not.toBeNull();
  });

  it("draws the latest-kill heatmap from each system's newest kill", async () => {
    const fetchMock = respondWith(1);
    vi.stubGlobal('fetch', fetchMock);
    await render(nodeAt(0), NO_SIGNATURES, 'latestKills');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/map/7/recent-kills?view=latest',
      expect.anything(),
    );
    expect(container.querySelector('path[data-heat-level="0.8"]')).not.toBeNull();
  });

  it("draws the ISK heatmap from each system's total, and clears it when switched away", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      Response.json({
        ok: true,
        kills: url.endsWith('view=value') ? [{ systemId: 31000005, iskDestroyed: 20e9 }] : [],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await render(nodeAt(0), NO_SIGNATURES, 'iskDestroyed');
    expect(fetchMock).toHaveBeenCalledWith('/api/map/7/recent-kills?view=value', expect.anything());
    expect(container.querySelector('path[data-heat-level="0.8"]')).not.toBeNull();
    await render(nodeAt(0), NO_SIGNATURES, 'kills');
    expect(zone()).toBeNull();
  });

  it('draws the hunting heatmap from the scores it is given', async () => {
    const huntingAt = (systemId: number): MapHunting => ({
      hour: new Date().toISOString(),
      systems: [{ systemId, score: 5_000, targets: [] }],
    });
    await render(nodeAt(0), NO_SIGNATURES, 'hunting');
    expect(zone()).toBeNull();
    await render(nodeAt(0), NO_SIGNATURES, 'hunting', huntingAt(30002813));
    expect(zone()).toBeNull();
    await render(nodeAt(0), NO_SIGNATURES, 'hunting', huntingAt(31000005));
    expect(container.querySelector('path[data-heat-level="0.8"]')).not.toBeNull();
  });

  describe('danger', () => {
    const campMarks = () => Array.from(container.querySelectorAll('[data-slot="camp-mark"]'));
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const camp = (pilots: number, lastAt: string) => ({ gate: 'Nourvukaiken', pilots, lastAt });
    const respondWithGangs = (...gangs: object[]) => {
      const fetchMock = vi.fn(async (url: string) =>
        Response.json({
          ok: true,
          kills: url.endsWith('view=gangs')
            ? gangs.map((gang) => ({ systemId: 31000005, pilots: 15, camps: [], ...gang }))
            : [],
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      return fetchMock;
    };

    it('marks a possible camp beside its system, without taking pointer events', async () => {
      const fetchMock = respondWithGangs({
        lastAt: minutesAgo(3),
        camps: [camp(12, minutesAgo(3))],
      });
      await render(nodeAt(0), NO_SIGNATURES, 'danger');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/map/7/recent-kills?view=gangs',
        expect.anything(),
      );
      expect(container.querySelector('path[data-heat-level="0.8"]')).not.toBeNull();
      expect(campMarks().map((m) => m.textContent)).toEqual(['Camp?12 pilots']);
      expect(campMarks()[0]!.className).toContain('pointer-events-none');
      // Centred on a card of the assumed 145 by 45, below the badges on its bottom corners.
      expect(campMarks()[0]!.getAttribute('style')).toContain(
        'translate(72.5px, 53px) translateX(-50%)',
      );

      const before = campMarks()[0]!.getAttribute('style');
      await render(nodeAt(250), NO_SIGNATURES, 'danger');
      expect(campMarks()[0]!.getAttribute('style')).not.toBe(before);

      await render(nodeAt(0), NO_SIGNATURES, 'kills');
      expect(campMarks()).toEqual([]);
    });

    it('heats a gang away from gates without marking it', async () => {
      respondWithGangs({ lastAt: minutesAgo(3) });
      await render(nodeAt(0), NO_SIGNATURES, 'danger');
      expect(zone()).not.toBeNull();
      expect(campMarks()).toEqual([]);
    });

    it('drops the mark once the last kill on the gate is over 30 minutes old, keeping the heat', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
      vi.setSystemTime('2027-01-02T12:00:10Z');
      try {
        // The gang killed elsewhere since, which keeps it about but not on the gate.
        respondWithGangs({ lastAt: minutesAgo(1), camps: [camp(12, minutesAgo(28.5))] });
        await render(nodeAt(0), NO_SIGNATURES, 'danger');
        expect(campMarks()).toHaveLength(1);
        await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
        expect(campMarks()).toHaveLength(1);
        await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
        expect(campMarks()).toEqual([]);
        expect(zone()).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
