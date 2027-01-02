import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ReactFlow, type Node } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeatmapControl } from '@/components/map/HeatmapControl';
import { HeatmapLayer } from '@/components/map/HeatmapLayer';
import { usePrimeTime, usePrimeTimeChoice } from '@/components/map/usePrimeTime';
import { gridIndex } from '@/lib/map/activityGrid';
import type { MapSystemActivity, MapSystemNode } from '@/types';

vi.mock('@/lib/realtime/useRealtime', () => ({ useRealtimeEvents: () => {} }));

const SYSTEMS = [100, 200, 300, 400].map((systemId, i) => ({
  id: String(i + 1),
  systemId,
  name: `System ${systemId}`,
  alias: null,
})) as unknown as MapSystemNode[];
const NODES: Node[] = SYSTEMS.map((system, i) => ({
  id: system.id,
  type: 'system',
  position: { x: i * 1_000, y: 0 },
  data: {},
}));

/** Kills at 19:00 to 21:00 on every weekday. */
const evenings = () => {
  const grid = new Array<number>(168).fill(0);
  for (let weekday = 0; weekday < 7; weekday++) {
    for (const hour of [19, 20, 21]) grid[gridIndex(weekday, hour)] = 10;
  }
  return grid;
};
const ready = (systemId: number): MapSystemActivity => ({
  systemId,
  status: 'ready',
  grid: evenings(),
});

const NO_DANGER = { gangs: [], nowMs: 0 };

/** The heatmap as `MapCanvas` wires it: the key lies over the canvas, in a layer that lets presses through. */
function MapWithPrimeTime({ systems }: { systems: MapSystemNode[] }) {
  const primeTime = usePrimeTime('7', systems, true);
  const choice = usePrimeTimeChoice(true);
  return (
    <div>
      <ReactFlow nodes={NODES} edges={[]}>
        <HeatmapLayer
          kind="primeTime"
          mapId="7"
          systems={systems}
          signatures={[]}
          thresholdMinutes={60}
          danger={NO_DANGER}
          hunting={null}
          primeTime={primeTime}
          primeTimeAt={choice.at}
        />
      </ReactFlow>
      <div className="pointer-events-none">
        <HeatmapControl
          value="primeTime"
          onChange={() => {}}
          systems={systems}
          danger={NO_DANGER}
          hunting={null}
          primeTime={primeTime}
          primeTimeChoice={choice}
        />
      </div>
    </div>
  );
}

describe('prime time on the map', () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetchMock = vi.fn();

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
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    // A Friday.
    vi.setSystemTime('2027-01-01T20:30:00Z');
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    answer(ready(100), ready(200));
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  const answer = (...systems: MapSystemActivity[]) =>
    fetchMock.mockImplementation(async () => Response.json({ ok: true, systems }));
  async function show(systems = SYSTEMS) {
    await act(async () => root.render(<MapWithPrimeTime systems={systems} />));
    await settle();
  }

  const zone = () => container.querySelector('path[data-heat-level="0.07"]');
  const picker = () => container.querySelector('[aria-label="Time of the week"]')!;
  const shown = () => picker().querySelector('span')!.textContent;
  const slider = () => picker().querySelector<HTMLInputElement>('input[type="range"]')!;
  const weekday = (name: string) =>
    picker().querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
  const now = () => picker().querySelector('button')!;
  const key = () => container.querySelector('[data-slot="heatmap-legend"]')!.textContent!;

  async function slideTo(hour: number) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setValue.call(slider(), String(hour));
      slider().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
  }

  it('reshapes the zones as the slider moves, without a request', async () => {
    await show();
    expect(shown()).toBe('Friday 20:00 EVE');
    expect(now().getAttribute('aria-pressed')).toBe('true');
    expect(zone()).not.toBeNull();
    for (const hour of [15, 10, 5]) await slideTo(hour);
    expect(shown()).toBe('Friday 05:00 EVE');
    expect(now().getAttribute('aria-pressed')).toBe('false');
    expect(zone()).toBeNull();
    await act(async () => weekday('Tuesday').click());
    await slideTo(21);
    expect(shown()).toBe('Tuesday 21:00 EVE');
    expect(zone()).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns to the clock with "Now"', async () => {
    await show();
    await slideTo(5);
    await act(async () => now().click());
    expect(shown()).toBe('Friday 20:00 EVE');
    expect(now().getAttribute('aria-pressed')).toBe('true');
  });

  it('does not pan the map when dragged', async () => {
    await show();
    const viewport = () =>
      container.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform;
    const pane = container.querySelector('.react-flow__pane')!;
    // jsdom does no hit testing, so this stands in for it: a press falls through to the canvas
    // unless the nearest pointer-events class at or above the element takes it.
    const pressed = (element: Element) =>
      element
        .closest('.pointer-events-auto, .pointer-events-none')
        ?.classList.contains('pointer-events-auto')
        ? element
        : pane;
    const drag = (over: Element) =>
      act(async () => {
        const from = pressed(over);
        const at = (type: string, x: number, target: EventTarget) => {
          const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x });
          // jsdom does not take Vitest's `window` in the constructor, and the canvas reads it.
          Object.defineProperty(event, 'view', { value: window });
          target.dispatchEvent(event);
        };
        at('mousedown', 0, from);
        at('mousemove', 60, window);
        at('mouseup', 60, window);
      });
    const before = viewport();
    await drag(slider());
    await drag(weekday('Monday'));
    expect(viewport()).toBe(before);
    await drag(pane);
    expect(viewport()).not.toBe(before);
  });

  describe('by keyboard', () => {
    /** The browser's own handling of an arrow key on a slider, which jsdom leaves out. */
    async function arrow(direction: 'ArrowLeft' | 'ArrowRight') {
      const input = document.activeElement as HTMLInputElement;
      await act(async () => {
        const event = new KeyboardEvent('keydown', {
          key: direction,
          bubbles: true,
          cancelable: true,
        });
        if (!input.dispatchEvent(event)) return;
        if (direction === 'ArrowRight') input.stepUp();
        else input.stepDown();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    it('steps the slider by the hour, and stops at the ends of the day', async () => {
      await show();
      slider().focus();
      expect(document.activeElement).toBe(slider());
      await arrow('ArrowLeft');
      expect(shown()).toBe('Friday 19:00 EVE');
      expect(slider().getAttribute('aria-valuetext')).toBe('19:00 EVE');
      for (let i = 0; i < 6; i++) await arrow('ArrowRight');
      expect(shown()).toBe('Friday 23:00 EVE');
      expect(document.activeElement).toBe(slider());
    });

    it('offers the weekdays as one group of radio buttons, and "Now" as a button', async () => {
      await show();
      const days = Array.from(picker().querySelectorAll<HTMLInputElement>('input[type="radio"]'));
      expect(days).toHaveLength(7);
      expect(new Set(days.map((day) => day.name)).size).toBe(1);
      expect(days.filter((day) => day.checked)).toEqual([weekday('Friday')]);
      for (const control of [...days, slider(), now()]) {
        control.focus();
        expect(document.activeElement).toBe(control);
        expect(control.closest('[aria-hidden="true"]')).toBeNull();
        expect(control.tabIndex).toBe(0);
      }
    });
  });

  describe('what the key says about the data', () => {
    const SAFE = 'Quiet does not mean safe';

    it('counts every system without a grid, not the quiet ones', async () => {
      answer(
        ready(100),
        ready(200),
        { systemId: 300, status: 'tooFewKills' },
        { systemId: 400, status: 'notFetched' },
      );
      await show();
      expect(key()).toContain(
        'Not enough data for 2 of 4 systems. Unshaded can mean unknown, not quiet.',
      );
      await slideTo(5);
      expect(zone()).toBeNull();
      expect(key()).toContain('Not enough data for 2 of 4 systems');
      expect(key()).toContain(SAFE);
    });

    it('leaves out a system that is no longer on the map', async () => {
      answer(ready(100), { systemId: 999, status: 'tooFewKills' });
      await show();
      expect(key()).not.toContain('Not enough data');
      expect(key()).toContain(SAFE);
    });

    it('says when there is no answer yet', async () => {
      fetchMock.mockReturnValue(new Promise(() => {}));
      await show();
      expect(key()).toContain('Loading weekly activity…');
      expect(key()).not.toContain('Not enough data');
      answer(ready(100));
      await show([SYSTEMS[0]!]);
      expect(key()).not.toContain('Loading');
    });
  });
});
