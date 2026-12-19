import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Tooltip } from '@base-ui/react/tooltip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/lib/character/client', () => ({
  setWaypointOnServer: vi.fn(),
  setWaypointsOnServer: vi.fn(),
}));
vi.mock('@/components/map/MapActiveCharContext', () => ({ useMapActiveChar: vi.fn() }));

import { toast } from 'sonner';
import { useMapActiveChar } from '@/components/map/MapActiveCharContext';
import { RouteDestinationMenu, RouteWaypointMenu } from '@/components/sidebar/RouteWaypointMenu';
import { setWaypointsOnServer } from '@/lib/character/client';

const mockSet = vi.mocked(setWaypointsOnServer);

const ALPHA = { id: 1, name: 'Alpha', systemId: 100 };
const BRAVO = { id: 2, name: 'Bravo', systemId: 200 };

function setChars(locatedChars: (typeof ALPHA)[], activeCharId: number | null) {
  vi.mocked(useMapActiveChar).mockReturnValue({
    activeCharId,
    activeCharSystemId: null,
    locatedChars,
    setPickedCharId: vi.fn(),
  });
}

describe('RouteWaypointMenu', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.clearAllMocks();
    mockSet.mockResolvedValue({ ok: true });
    setChars([ALPHA, BRAVO], 2);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const mount = () =>
    act(() =>
      root.render(
        <RouteWaypointMenu destinationId={30} label="Jita" trigger={<button type="button" />} />,
      ),
    );

  const mountDestination = (
    props: { pathWaypointsFor?: (pilotSystemId: number) => number[]; pathDisabled?: boolean } = {},
  ) =>
    act(() =>
      root.render(
        <RouteDestinationMenu
          destinationId={30}
          pathWaypointsFor={props.pathWaypointsFor ?? (() => [10, 20, 30])}
          pathDisabled={props.pathDisabled ?? false}
          label="Jita"
          trigger={<button type="button" />}
        >
          Jita
        </RouteDestinationMenu>,
      ),
    );

  const trigger = () => container.querySelector<HTMLButtonElement>('button')!;
  const actions = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-slot="menu-content"] > [data-slot="menu-item"], [data-slot="menu-content"] > [data-slot="menu-submenu-trigger"]',
      ),
    );
  const submenuItems = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-slot="menu-submenu-content"] [data-slot="menu-item"]',
      ),
    );

  /** A full mouse click, since the menu opens on mouse down. */
  async function click(el: HTMLElement, shiftKey = false) {
    await act(async () => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        el.dispatchEvent(
          new MouseEvent(type, { bubbles: true, cancelable: true, shiftKey, button: 0, detail: 1 }),
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }

  /** Opens the marker menu and its character submenu. */
  async function openMarkerCharacters() {
    await click(trigger());
    await click(actions()[0]!);
  }

  it('offers "Set destination", which opens onto the characters', async () => {
    mount();
    await click(trigger());
    expect(actions().map((x) => x.textContent)).toEqual(['Set destination']);
    await click(actions()[0]!);
    expect(submenuItems().map((i) => i.textContent)).toEqual(['All characters', 'Alpha', 'Bravo']);
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('acts directly from "Set destination" with a single character', async () => {
    setChars([ALPHA], 1);
    mount();
    await click(trigger());
    expect(actions().map((x) => x.textContent)).toEqual(['Set destination']);
    expect(document.querySelector('[data-slot="menu-submenu-trigger"]')).toBeNull();
    await click(actions()[0]!);
    expect(mockSet.mock.calls).toEqual([[{ characterId: 1, destinationIds: [30] }]]);
  });

  it('disables "Set destination" when no character is located', async () => {
    setChars([], null);
    mount();
    await click(trigger());
    expect(actions().map((x) => x.textContent)).toEqual(['Set destination', 'No located characters']);
    expect(actions().every((x) => x.hasAttribute('data-disabled'))).toBe(true);
  });

  it('sends to the chosen character', async () => {
    mount();
    await openMarkerCharacters();
    await click(submenuItems()[1]!);
    expect(mockSet.mock.calls).toEqual([[{ characterId: 1, destinationIds: [30] }]]);
    expect(toast.success).toHaveBeenCalledWith('Waypoint set to Jita');
  });

  it('sends to every located character from "All characters"', async () => {
    mount();
    await openMarkerCharacters();
    await click(submenuItems()[0]!);
    expect(mockSet.mock.calls.map(([args]) => args.characterId)).toEqual([1, 2]);
    expect(toast.success).toHaveBeenCalledWith('Destination set for all 2 characters');
  });

  it('opens the menu on Shift+click rather than sending', async () => {
    mount();
    await click(trigger(), true);
    expect(actions()).toHaveLength(1);
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('keeps the trigger focusable but blocks the action while a send is in flight', async () => {
    setChars([ALPHA], 1);
    mockSet.mockReturnValue(new Promise(() => {}));
    mount();
    await click(trigger());
    await click(actions()[0]!);
    expect(trigger().disabled).toBe(false);
    await click(trigger());
    expect(actions()[0]!.hasAttribute('data-disabled')).toBe(true);
    await click(actions()[0]!);
    expect(mockSet).toHaveBeenCalledOnce();
  });

  it('works on a trigger that is also a tooltip trigger', async () => {
    act(() =>
      root.render(
        <Tooltip.Root>
          <RouteWaypointMenu
            destinationId={30}
            label="Jita"
            trigger={<Tooltip.Trigger render={<button type="button" />} aria-label="hop" />}
          />
        </Tooltip.Root>,
      ),
    );
    expect(trigger().getAttribute('aria-label')).toBe('hop');
    await click(trigger());
    expect(actions().map((x) => x.textContent)).toEqual(['Set destination']);
  });

  describe('destination name', () => {
    const LABELS = ['Set path waypoints', 'Set destination'];

    it.each([
      ['Set path waypoints', 0, [10, 20, 30], '3 waypoints set to Jita'],
      ['Set destination', 1, [30], 'Waypoint set to Jita'],
    ])('with one character, "%s" acts directly', async (_name, index, destinationIds, message) => {
      setChars([ALPHA], 1);
      mountDestination();
      await click(trigger());
      expect(actions().map((a) => a.textContent)).toEqual(LABELS);
      expect(document.querySelector('[data-slot="menu-submenu-trigger"]')).toBeNull();
      await click(actions()[index]!);
      expect(mockSet.mock.calls).toEqual([[{ characterId: 1, destinationIds }]]);
      expect(toast.success).toHaveBeenCalledWith(message);
    });

    it.each([
      ['Set path waypoints', 0, [10, 20, 30]],
      ['Set destination', 1, [30]],
    ])('with several characters, "%s" opens onto them', async (_name, index, destinationIds) => {
      mountDestination();
      await click(trigger());
      await click(actions()[index]!);
      expect(mockSet).not.toHaveBeenCalled();
      expect(submenuItems().map((i) => i.textContent)).toEqual(['All characters', 'Alpha', 'Bravo']);
      await click(submenuItems()[2]!);
      expect(mockSet.mock.calls).toEqual([[{ characterId: 2, destinationIds }]]);
    });

    it('sends the path to every character from "All characters"', async () => {
      mountDestination();
      await click(trigger());
      await click(actions()[0]!);
      await click(submenuItems()[0]!);
      expect(mockSet.mock.calls.map(([args]) => args)).toEqual([
        { characterId: 1, destinationIds: [10, 20, 30] },
        { characterId: 2, destinationIds: [10, 20, 30] },
      ]);
    });

    it('builds each character its own path and words the summary for it', async () => {
      mountDestination({ pathWaypointsFor: (systemId) => [systemId, 30] });
      await click(trigger());
      await click(actions()[0]!);
      await click(submenuItems()[0]!);
      expect(mockSet.mock.calls.map(([args]) => args.destinationIds)).toEqual([
        [100, 30],
        [200, 30],
      ]);
      expect(toast.success).toHaveBeenCalledWith('Path waypoints set for all 2 characters');
    });

    it('will not open the character list of a disabled path action', async () => {
      mountDestination({ pathDisabled: true });
      await click(trigger());
      await click(actions()[0]!);
      expect(submenuItems()).toHaveLength(0);
      expect(mockSet).not.toHaveBeenCalled();
    });

    it('disables both actions with no located character', async () => {
      setChars([], null);
      mountDestination();
      await click(trigger());
      expect(actions().map((a) => a.textContent)).toEqual([...LABELS, 'No located characters']);
      expect(actions().every((a) => a.hasAttribute('data-disabled'))).toBe(true);
    });

    it('disables only the path action when told to', async () => {
      setChars([ALPHA], 1);
      mountDestination({ pathDisabled: true });
      await click(trigger());
      expect(actions().map((a) => a.hasAttribute('data-disabled'))).toEqual([true, false]);
      await click(actions()[0]!);
      expect(mockSet).not.toHaveBeenCalled();
    });

    it('opens the menu on Shift+click rather than sending', async () => {
      mountDestination();
      await click(trigger(), true);
      expect(actions()).toHaveLength(2);
      expect(mockSet).not.toHaveBeenCalled();
    });
  });
});
