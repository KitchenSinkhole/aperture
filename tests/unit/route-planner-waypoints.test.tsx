import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/app/(app)/actions/routes', () => ({
  addRouteDestinationAction: vi.fn(),
  removeRouteDestinationAction: vi.fn(),
  setRoutePrefsAction: vi.fn(),
}));
vi.mock('@/lib/map/client', () => ({ searchSystemsOnServer: vi.fn() }));
vi.mock('@/lib/http/fetchJson', () => ({ requestJson: vi.fn() }));
vi.mock('@/lib/character/client', () => ({ setWaypointsOnServer: vi.fn() }));
vi.mock('@/components/map/MapActiveCharContext', () => ({ useMapActiveChar: vi.fn() }));

import { useMapActiveChar } from '@/components/map/MapActiveCharContext';
import { RoutePlannerModule } from '@/components/sidebar/RoutePlannerModule';
import { setWaypointsOnServer } from '@/lib/character/client';
import { requestJson } from '@/lib/http/fetchJson';
import type { RouteHop, RoutePlan, RoutePrefs } from '@/types';

const hop = (systemId: number, via: RouteHop['via']): RouteHop => ({
  systemId,
  name: `K${systemId}`,
  security: 'H',
  securityStatus: 0.9,
  via,
  connectionId: null,
  onMap: false,
  tag: null,
  viaSigId: null,
});

/** A chain entered straight from the source, system 1. */
const PLAN: RoutePlan = {
  destinationSystemId: 4,
  destinationName: 'K4',
  reachable: true,
  jumps: 2,
  hops: [hop(1, 'origin'), hop(3, 'wh'), hop(4, 'gate')],
};

const PREFS: RoutePrefs = {
  safety: 'shortest',
  minShipClass: null,
  avoidReduced: false,
  avoidCritical: false,
  avoidEol: false,
  includeEveScout: false,
};

const ALPHA = { id: 1, name: 'Alpha', systemId: 1 };
const BRAVO = { id: 2, name: 'Bravo', systemId: 99 };

describe('RoutePlannerModule — path waypoints', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    vi.clearAllMocks();
    vi.mocked(setWaypointsOnServer).mockResolvedValue({ ok: true });
    vi.mocked(useMapActiveChar).mockReturnValue({
      activeCharId: 1,
      activeCharSystemId: 1,
      locatedChars: [ALPHA, BRAVO],
      setPickedCharId: vi.fn(),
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

  const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const mount = () =>
    act(() =>
      root.render(
        <RoutePlannerModule
          mapId="1"
          selectedSystemId={null}
          initialPrefs={PREFS}
          allowZarzakh={false}
          initialDestinations={[
            { id: 5, systemId: 4, name: 'K4', label: null, security: 'H', securityStatus: 0.9 },
          ]}
          systems={[]}
          connections={[]}
          signatures={[]}
        />,
      ),
    );

  async function click(el: Element) {
    await act(async () => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail: 1 }));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }

  const nameTrigger = () =>
    container.querySelector('button[title="Set destination or path waypoints"]')!;
  const pathAction = () => document.querySelector('[data-slot="menu-submenu-trigger"]')!;
  const characterEntries = () =>
    document.querySelectorAll('[data-slot="menu-submenu-content"] [data-slot="menu-item"]');

  it('adds the source as an entry only for the character who is not in it', async () => {
    vi.mocked(requestJson).mockResolvedValue({ ok: true, data: [PLAN] } as never);
    mount();
    await wait(400);
    await click(nameTrigger());
    await click(pathAction());
    await click(characterEntries()[0]!); // All characters
    expect(vi.mocked(setWaypointsOnServer).mock.calls.map(([args]) => args)).toEqual([
      { characterId: 1, destinationIds: [3, 4] },
      { characterId: 2, destinationIds: [1, 3, 4] },
    ]);
  });

  it('disables the path action until a plan has arrived', async () => {
    vi.mocked(requestJson).mockReturnValue(new Promise(() => {}));
    mount();
    await wait(400);
    await click(nameTrigger());
    expect(pathAction().hasAttribute('data-disabled')).toBe(true);
  });
});
