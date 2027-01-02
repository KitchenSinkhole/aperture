import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeatmapControl } from '@/components/map/HeatmapControl';
import { HeatZones } from '@/components/map/HeatmapLayer';
import { useHeatmapStrength, useMapHeatmap } from '@/components/map/useMapHeatmap';
import { HEAT_LEVELS, zoneOpacity } from '@/lib/map/heatField';

function Harness() {
  const [heatmap, setHeatmap] = useMapHeatmap();
  return <HeatmapControl value={heatmap} onChange={setHeatmap} />;
}

function MapZones() {
  const [strength] = useHeatmapStrength();
  return <HeatZones kind="gas" spots={[{ id: 'a', x: 0, y: 0, heat: 1 }]} strength={strength} />;
}

describe('map heatmap UI', () => {
  let container: HTMLDivElement;
  let root: Root;
  let store: Map<string, string>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function click(el: Element) {
    await act(async () => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        el.dispatchEvent(
          new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1 }),
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }

  const trigger = () => container.querySelector('button[aria-label="Heatmap"]')!;
  const options = () => Array.from(document.querySelectorAll('[data-slot="menu-radio-item"]'));
  const legend = () => container.querySelector('[data-slot="heatmap-legend"]');

  async function choose(label: string) {
    await click(trigger());
    await click(options().find((o) => o.textContent === label)!);
  }

  it('starts off, offering every choice', async () => {
    act(() => root.render(<Harness />));
    expect(legend()).toBeNull();
    await click(trigger());
    expect(options().map((o) => o.textContent)).toEqual([
      'Unscanned signatures',
      'Gas sites',
      'Ore sites',
      'Kills, last hour',
      'Latest kills',
      'ISK destroyed, last 24h',
      'Danger, last 2h',
      'Off',
    ]);
    expect(options().at(-1)!.getAttribute('aria-checked')).toBe('true');
  });

  it('switches the heatmap on and off, remembering the choice', async () => {
    act(() => root.render(<Harness />));
    await choose('Unscanned signatures');
    expect(legend()?.textContent).toContain('Unscanned');
    expect(store.get('aperture:map:heatmap')).toBe('scanNeed');
    expect(options()).toHaveLength(0);
    await choose('Off');
    expect(legend()).toBeNull();
    expect(store.get('aperture:map:heatmap')).toBe('off');
  });

  it.each([
    ['Gas sites', 'gas', '14+'],
    ['Ore sites', 'ore', '14+'],
    ['Kills, last hour', 'kills', '110+'],
    ['Latest kills', 'latestKills', '6h agoNow'],
    ['ISK destroyed, last 24h', 'iskDestroyed', '≤10M10B+'],
    ['Danger, last 2h', 'danger', 'Solo15+ pilots'],
  ])('switches to %s with its own legend', async (label, value, range) => {
    act(() => root.render(<Harness />));
    await choose(label);
    expect(legend()?.textContent).toBe(`${label}${range}`);
    expect(store.get('aperture:map:heatmap')).toBe(value);
  });

  it("turns off from the key's close button", async () => {
    store.set('aperture:map:heatmap', 'gas');
    act(() => root.render(<Harness />));
    await click(container.querySelector('button[aria-label="Turn heatmap off"]')!);
    expect(legend()).toBeNull();
    expect(store.get('aperture:map:heatmap')).toBe('off');
  });

  it('ignores an unrecognised stored choice', () => {
    store.set('aperture:map:heatmap', 'toString');
    act(() => root.render(<Harness />));
    expect(legend()).toBeNull();
  });

  it('restores a remembered choice', () => {
    store.set('aperture:map:heatmap', 'scanNeed');
    act(() => root.render(<Harness />));
    expect(legend()).not.toBeNull();
  });

  it('still switches when storage refuses the write', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    });
    act(() => root.render(<Harness />));
    await choose('Unscanned signatures');
    expect(legend()).not.toBeNull();
    await choose('Off');
    expect(legend()).toBeNull();
  });

  it('draws a click-through zone per heat level reached', () => {
    act(() => root.render(<HeatZones kind="gas" spots={[{ id: 'a', x: 0, y: 0, heat: 0.5 }]} />));
    const svg = container.querySelector('svg[data-slot="heatmap"]')!;
    expect(svg.getAttribute('class')).toContain('pointer-events-none');
    const paths = Array.from(svg.querySelectorAll('path'));
    expect(paths.map((p) => p.getAttribute('data-heat-level'))).toEqual(['0.07', '0.2', '0.35']);
    expect(paths.every((p) => p.getAttribute('d')!.startsWith('M'))).toBe(true);
  });

  it('draws each map band cut out of the one around it', () => {
    act(() => root.render(<HeatZones kind="gas" spots={[{ id: 'a', x: 0, y: 0, heat: 1 }]} />));
    const bands = Array.from(container.querySelectorAll('path[data-heat-level]'));
    expect(bands).toHaveLength(HEAT_LEVELS.length);
    HEAT_LEVELS.forEach((level, i) => {
      expect(Number(bands[i]!.getAttribute('fill-opacity'))).toBeCloseTo(zoneOpacity('gas', level));
      expect(bands[i]!.getAttribute('fill-rule')).toBe('evenodd');
    });
  });

  it('keys the heatmap with a smooth line along its colour ramp', async () => {
    act(() => root.render(<Harness />));
    await choose('Gas sites');
    const scale = container.querySelector<HTMLElement>('[data-slot="heatmap-scale"]')!;
    expect(scale.style.background).toContain('linear-gradient');
    expect(scale.childElementCount).toBe(0);
  });

  const slider = () =>
    document.querySelector<HTMLInputElement>('input[aria-label="Heatmap opacity"]')!;
  const bandOpacities = () =>
    Array.from(container.querySelectorAll('path[data-heat-level]'), (path) =>
      Number(path.getAttribute('fill-opacity')),
    );
  const menuItem = (text: string) =>
    Array.from(document.querySelectorAll('[data-slot="menu-item"]')).find((el) =>
      el.textContent!.startsWith(text),
    );
  async function press(key: string) {
    await act(async () => {
      menuItem('Opacity')!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    });
  }

  it('adjusts opacity from invisible to opaque, and resets it', async () => {
    act(() =>
      root.render(
        <>
          <Harness />
          <MapZones />
        </>,
      ),
    );
    await choose('Gas sites');
    const usual = bandOpacities();
    expect(usual).toHaveLength(HEAT_LEVELS.length);
    await click(trigger());
    expect(slider().value).toBe('50');
    expect(menuItem('Reset opacity')).toBeUndefined();

    for (let i = 0; i < 12; i++) await press('ArrowRight');
    expect(slider().value).toBe('100');
    expect(bandOpacities()).toEqual([1, 1, 1, 1, 1]);
    expect(store.get('aperture:map:heatmap-opacity')).toBe('1');

    for (let i = 0; i < 25; i++) await press('ArrowLeft');
    expect(slider().value).toBe('0');
    expect(bandOpacities()).toEqual([0, 0, 0, 0, 0]);

    await click(menuItem('Reset opacity')!);
    expect(slider().value).toBe('50');
    bandOpacities().forEach((value, i) => expect(value).toBeCloseTo(usual[i]!));
  });

  it.each(['', 'loud', '7'])('ignores a stored opacity of %j', async (stored) => {
    store.set('aperture:map:heatmap-opacity', stored);
    act(() => root.render(<Harness />));
    await click(trigger());
    expect(slider().value).toBe('50');
  });
});
