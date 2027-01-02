import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeatmapControl } from '@/components/map/HeatmapControl';
import { HeatZones } from '@/components/map/HeatmapLayer';
import { useHeatmapStrength, useMapHeatmap } from '@/components/map/useMapHeatmap';
import { usePrimeTimeChoice } from '@/components/map/usePrimeTime';
import { HEAT_LEVELS, zoneOpacity } from '@/lib/map/heatField';
import type { HuntingTarget, MapCamp, MapDanger, MapHunting, MapSystemNode } from '@/types';

const SYSTEMS = [
  { id: '1', systemId: 100, name: 'Nourvukaiken', alias: null },
  { id: '2', systemId: 200, name: 'Tama', alias: null },
] as unknown as MapSystemNode[];

const NO_DANGER: MapDanger = { gangs: [], nowMs: 0 };

function Harness({
  danger = NO_DANGER,
  hunting = null,
}: {
  danger?: MapDanger;
  hunting?: MapHunting | null;
}) {
  const [heatmap, setHeatmap] = useMapHeatmap();
  const primeTimeChoice = usePrimeTimeChoice(heatmap === 'primeTime');
  return (
    <HeatmapControl
      value={heatmap}
      onChange={setHeatmap}
      systems={SYSTEMS}
      danger={danger}
      hunting={hunting}
      primeTime={null}
      primeTimeChoice={primeTimeChoice}
    />
  );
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
  /** What names the key's list to a screen reader. */
  const listTitle = () => {
    const list = legend()!.querySelector('ul')!;
    expect(list.hasAttribute('aria-label')).toBe(false);
    return document.getElementById(list.getAttribute('aria-labelledby')!)!;
  };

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
      'Hunting grounds',
      'Prime time',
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

  describe('hunting key', () => {
    const SCALE = 'Hunting groundsFew NPC killsMany';
    const showKey = (hunting: MapHunting | null) => {
      store.set('aperture:map:heatmap', 'hunting');
      act(() => root.render(<Harness hunting={hunting} />));
      const text = legend()!.textContent!;
      expect(text.startsWith(SCALE)).toBe(true);
      return text.slice(SCALE.length);
    };
    const HOUR = '2027-01-01T22:00:00.000Z';
    const target = (systemId: number, systemName: string, jumps: number, npcKills: number) =>
      ({
        systemId,
        systemName,
        jumps,
        npcKills,
        score: npcKills * (1 - jumps / 6),
      }) satisfies HuntingTarget;

    it('names the best targets with their exit, and the time of the data', () => {
      const text = showKey({
        hour: HOUR,
        systems: [
          {
            systemId: 100,
            score: 1,
            targets: [target(200, 'Tama', 1, 1_200), target(300, 'Sujarento', 2, 1)],
          },
          { systemId: 200, score: 1, targets: [target(200, 'Tama', 0, 1_200)] },
        ],
      });
      expect(text).toBe(
        'Best targets' +
          'Tama 1,200 NPC kills On this map' +
          'Sujarento 1 NPC kill 2 jumps from Nourvukaiken' +
          'Hourly data from 22:00 EVE',
      );
      expect(listTitle().textContent).toBe('Best targets');
      expect(listTitle().getAttribute('aria-hidden')).toBe('true');
    });

    it.each<[string, MapHunting | null]>([
      ['Loading NPC kills…', null],
      ['No recent NPC kill data', { hour: null, systems: [] }],
      ['No k-space systems on this map', { hour: HOUR, systems: [] }],
      [
        'No NPC kills in lowsec or nullsec nearbyHourly data from 22:00 EVE',
        { hour: HOUR, systems: [{ systemId: 100, score: 0, targets: [] }] },
      ],
    ])('says "%s"', (text, hunting) => {
      expect(showKey(hunting)).toBe(text);
    });

    it('says there is no k-space system once the last one answered for is removed', () => {
      const removed = { systemId: 300, score: 1, targets: [target(300, 'Sujarento', 0, 50)] };
      expect(showKey({ hour: HOUR, systems: [removed] })).toBe('No k-space systems on this map');
    });

    it('shows none of it for another heatmap', () => {
      store.set('aperture:map:heatmap', 'danger');
      act(() => root.render(<Harness hunting={{ hour: null, systems: [] }} />));
      expect(legend()!.textContent).toBe('Danger, last 2hSolo15+ pilots');
    });
  });

  describe('danger key', () => {
    const NOW = Date.parse('2027-01-02T12:00:00Z');
    const lastAt = new Date(NOW).toISOString();
    const camp = (gate: string, pilots: number): MapCamp => ({ gate, pilots, lastAt });
    const showKey = (kind: string, ...camps: MapCamp[]) => {
      store.set('aperture:map:heatmap', kind);
      const gangs = [{ systemId: 200, pilots: 30, lastAt, camps }];
      act(() => root.render(<Harness danger={{ gangs, nowMs: NOW }} />));
      return legend()!;
    };

    it('lists the camps with their gate, each one of a system on its own', () => {
      const key = showKey('danger', camp('Kedama', 1), camp('Nourvukaiken', 12));
      expect(key.textContent).toBe(
        'Danger, last 2hSolo15+ pilots' +
          'Possible camps' +
          'Tama 12 pilots Nourvukaiken gate' +
          'Tama 1 pilot Kedama gate',
      );
      expect(listTitle().textContent).toBe('Possible camps');
      expect(listTitle().getAttribute('aria-hidden')).toBe('true');
    });

    it('adds nothing for a gang away from gates, or for another heatmap', () => {
      expect(showKey('danger').textContent).toBe('Danger, last 2hSolo15+ pilots');
      expect(legend()!.querySelector('ul')).toBeNull();
      act(() => root.unmount());
      root = createRoot(container);
      expect(showKey('gas', camp('Nourvukaiken', 12)).querySelector('ul')).toBeNull();
    });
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
