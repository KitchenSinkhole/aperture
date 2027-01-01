import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// These pull in Server Actions or need a provider, and none is under test.
vi.mock('@/components/map/SetDestinationItem', () => ({ SetDestinationItem: () => null }));
vi.mock('@/components/map/AddToRoutesItem', () => ({ AddToRoutesItem: () => null }));
vi.mock('@/components/map/SystemSoundMuteItem', () => ({ SystemSoundMuteItem: () => null }));

import { MapContextMenu } from '@/components/map/MapContextMenu';
import type { MapConnectionEdge, MapContextMenuTarget, MapSystemNode } from '@/types';

const SYSTEM: MapSystemNode = {
  id: 'node-1',
  systemId: 30000142,
  name: 'Jita',
  alias: null,
  tag: null,
  intelNotes: null,
  status: 'unknown',
  security: 'H',
  trueSec: 0.9,
  effect: null,
  regionName: 'The Forge',
  constellationName: 'Kimotoro',
  statics: [],
  staticTypeIds: [],
  tradeHub: null,
  locked: false,
  lockedByCharacterId: null,
  lockedByName: null,
  rallyAt: null,
  positionX: 0,
  positionY: 0,
};


const CONNECTION: MapConnectionEdge = {
  id: '55',
  source: SYSTEM.id,
  target: '99',
  scope: 'wh',
  massStatus: 'fresh',
  jumpMassClass: null,
  eolStage: 'none',
  preserveMass: false,
  isRolling: false,
  isStatic: false,
  sourceBubbled: false,
  targetBubbled: false,
  eolAt: null,
  eolSource: null,
  createdAt: '2026-09-22T00:00:00.000Z',
};

const AT = { x: 10, y: 10 };
const ON_SYSTEM: MapContextMenuTarget = { kind: 'system', id: SYSTEM.id, ...AT };
const ON_CONNECTION: MapContextMenuTarget = { kind: 'connection', id: CONNECTION.id, ...AT };

describe('History (MapContextMenu)', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = vi.fn<() => void>();

  const open = (target: MapContextMenuTarget, canViewHistory: boolean) =>
    act(async () =>
      root.render(
        <MapContextMenu
          target={target}
          onClose={onClose}
          mapId="7"
          canViewHistory={canViewHistory}
          systems={[SYSTEM]}
          connections={[CONNECTION]}
          homeMapSystemId={null}
          selectedSystemIds={new Set()}
          onSystemPatch={vi.fn()}
          onSystemRemove={vi.fn()}
          onSystemRemoveSelected={vi.fn()}
          onConnectionPatch={vi.fn()}
          onConnectionDelete={vi.fn()}
          onAddSystemAt={vi.fn()}
          onDeleteSubchain={vi.fn()}
          onDeleteSubchainPick={vi.fn()}
          onDeleteDisconnected={vi.fn()}
          onPingSystem={vi.fn()}
          notes={[]}
          onAddNoteAt={vi.fn()}
          onNotePatch={vi.fn()}
          onNoteRemove={vi.fn()}
        />,
      ),
    );

  const items = () => [...document.body.querySelectorAll<HTMLElement>('[role=menuitem]')];
  const history = () => items().find(({ textContent }) => textContent === 'History');

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    onClose.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it.each([
    ['system', ON_SYSTEM, `/map/7/audit/trace/system/${SYSTEM.id}`],
    ['connection', ON_CONNECTION, `/map/7/audit/trace/connection/${CONNECTION.id}`],
  ])('opens the trace of a %s in a new tab and closes', async (_, target, href) => {
    await open(target, true);
    const link = history()!;
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe(href);
    expect(link.getAttribute('target')).toBe('_blank');

    // Bubbles last, so it sees what the menu left of the click; jsdom cannot navigate.
    let isFollowed = false;
    const follow = (event: MouseEvent) => {
      isFollowed = !event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener('click', follow);
    await act(async () => link.click());
    window.removeEventListener('click', follow);
    expect(isFollowed).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each([
    ['system', ON_SYSTEM],
    ['connection', ON_CONNECTION],
  ])('is absent from the menu of a %s without the capability', async (_, target) => {
    await open(target, false);
    expect(items().length).toBeGreaterThan(0);
    expect(history()).toBeUndefined();
  });
});
