import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ConnectionMode, Position, ReactFlow } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectionEdge } from '@/components/map/ConnectionEdge';
import { MapPresenceProvider } from '@/components/map/MapPresenceContext';
import { RollOffProvider, useIsRollingOff } from '@/components/map/RollOffContext';
import { SystemNode } from '@/components/map/SystemNode';
import { RALLY_UNDERGLOW, ROLL_OFF_UNDERGLOW } from '@/components/map/underglowPresets';
import type { MapPresenceEntry } from '@/lib/map/loadMap';
import type { BlackoutStatus, MapConnectionEdge, MapSystemNode } from '@/types';

vi.mock('@/lib/realtime/useRealtime', () => ({ useRealtimeEvents: () => {} }));

const ME = 1;
const HOME = '1';
const OFF: BlackoutStatus = { active: false, since: null, cleared: false };
const RESTRICTED: BlackoutStatus = {
  active: true,
  since: '2026-10-23T12:00:00.000Z',
  cleared: false,
};

function system(id: string, rallyAt: string | null = null): MapSystemNode {
  return {
    id,
    systemId: 31000000 + Number(id),
    name: `J10000${id}`,
    alias: null,
    tag: null,
    intelNotes: null,
    status: 'unknown',
    security: 'C3',
    trueSec: null,
    effect: null,
    regionName: 'R',
    constellationName: 'C',
    statics: [],
    staticTypeIds: [],
    tradeHub: null,
    locked: false,
    lockedByCharacterId: null,
    lockedByName: null,
    rallyAt,
    positionX: Number(id) * 300,
    positionY: 0,
  };
}

function hole(id: string, source: string, target: string, isRolling = false): MapConnectionEdge {
  return {
    id,
    source,
    target,
    scope: 'wh',
    massStatus: 'fresh',
    jumpMassClass: null,
    eolStage: 'none',
    preserveMass: false,
    isRolling,
    isStatic: false,
    sourceBubbled: false,
    targetBubbled: false,
    eolAt: null,
    eolSource: null,
    createdAt: '2026-10-23T12:00:00.000Z',
  };
}

function pilot(characterId: number, mapSystemId: string, userId = ME): MapPresenceEntry {
  return {
    characterId,
    characterName: `Pilot ${characterId}`,
    userId,
    mainCharacterId: null,
    mainCharacterName: null,
    systemId: 31000000 + Number(mapSystemId),
    systemName: null,
    systemSecurity: null,
    systemTrueSec: null,
    shipTypeId: null,
    shipTypeName: null,
    shipClass: null,
    shipName: null,
    locationAt: '2026-10-23T11:00:00.000Z',
  };
}

const nodeTypes = { system: SystemNode };
const edgeTypes = { connection: ConnectionEdge };
const handles = [Position.Top, Position.Right, Position.Bottom, Position.Left].map((position) => ({
  id: position,
  type: 'source' as const,
  position,
  x: 0,
  y: 0,
  width: 12,
  height: 12,
}));

type Chain = {
  systems: MapSystemNode[];
  connections: MapConnectionEdge[];
  homeId?: string | null;
  presence?: MapPresenceEntry[];
  blackout?: BlackoutStatus;
};

const NO_PRESENCE: MapPresenceEntry[] = [];

/** The canvas wiring `MapCanvas` does, minus everything unrelated to rolling. */
function Canvas({ systems, connections, homeId = HOME, presence, blackout = OFF }: Chain) {
  return (
    <MapPresenceProvider
      initial={presence ?? NO_PRESENCE}
      mapId="7"
      blackout={blackout}
      viewerUserId={ME}
    >
      <RollOffProvider
        systems={systems}
        connections={connections}
        homeMapSystemId={homeId}
        pilotsHidden={blackout.active && !blackout.cleared}
      >
        <ReactFlow
          nodes={systems.map((s) => ({
            id: s.id,
            type: 'system',
            position: { x: s.positionX, y: s.positionY },
            width: 120,
            height: 40,
            handles,
            data: s,
          }))}
          edges={connections.map((c) => ({
            id: c.id,
            type: 'connection',
            source: c.source,
            target: c.target,
            data: {
              ...c,
              mapId: '7',
              wormholeTypeId: null,
              wormholeCode: null,
              onEndpointContextMenu: () => {},
            },
          }))}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
        />
      </RollOffProvider>
    </MapPresenceProvider>
  );
}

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

const render = (chain: Chain) =>
  act(async () => {
    root.render(<Canvas {...chain} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const nodeEl = (id: string) => container.querySelector(`.react-flow__node[data-id="${id}"]`)!;
const glows = (id: string) =>
  [...nodeEl(id).querySelectorAll<HTMLElement>('.animate-underglow')].map((el) =>
    el.style.getPropertyValue('--underglow-color'),
  );
const isMarked = (id: string) =>
  glows(id).includes(ROLL_OFF_UNDERGLOW.color) && nodeEl(id).textContent!.includes('ROLL');
const marked = () =>
  [...container.querySelectorAll('.react-flow__node')]
    .map((el) => el.getAttribute('data-id')!)
    .filter(isMarked);

async function rollingTooltip(): Promise<string> {
  const badge = container.querySelector('.lucide-refresh-cw')!.parentElement!;
  await act(async () => {
    badge.dispatchEvent(new MouseEvent('mouseenter'));
    badge.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 700));
  });
  const warning = [...document.querySelectorAll('div')].filter(
    (el) => !container.contains(el) && el.textContent!.startsWith('ROLLING'),
  );
  return warning.at(-1)?.textContent ?? '';
}

// Home 1 - 2 - 3 - 4
const SYSTEMS = ['1', '2', '3', '4'].map((id) => system(id));
const branch = (rolling: boolean) => [
  hole('a', '1', '2'),
  hole('b', '2', '3', rolling),
  hole('c', '3', '4'),
];

describe('roll-off marks', () => {
  it('appear when Rolling is ticked and go when it is cleared', async () => {
    await render({ systems: SYSTEMS, connections: branch(false) });
    expect(marked()).toEqual([]);
    await render({ systems: SYSTEMS, connections: branch(true) });
    expect(marked()).toEqual(['3', '4']);
    await render({ systems: SYSTEMS, connections: branch(false) });
    expect(marked()).toEqual([]);
    expect(container.textContent).not.toContain('ROLL');
  });

  it('go when a new connection gives another way home', async () => {
    await render({ systems: SYSTEMS, connections: branch(true) });
    expect(marked()).toEqual(['3', '4']);
    await render({ systems: SYSTEMS, connections: [...branch(true), hole('d', '4', '1')] });
    expect(marked()).toEqual([]);
  });

  it('follow the Home when it is set, moved and cleared', async () => {
    const chain = { systems: SYSTEMS, connections: branch(true) };
    await render({ ...chain, homeId: null });
    expect(marked()).toEqual([]);
    await render({ ...chain, homeId: '1' });
    expect(marked()).toEqual(['3', '4']);
    await render({ ...chain, homeId: '4' });
    expect(marked()).toEqual(['1', '2']);
    await render({ ...chain, homeId: null });
    expect(marked()).toEqual([]);
  });

  it('show together with a rally glow', async () => {
    const systems = SYSTEMS.map((s) =>
      s.id === '3' ? system('3', '2026-10-23T12:00:00.000Z') : s,
    );
    await render({ systems, connections: branch(true) });
    expect(isMarked('3')).toBe(true);
    expect(glows('3')).toContain(RALLY_UNDERGLOW.color);
    await render({ systems, connections: branch(false) });
    expect(glows('3')).toEqual([RALLY_UNDERGLOW.color]);
  });

  it('re-render only the systems whose mark changed', () => {
    const renders: string[] = [];
    function Probe({ id }: { id: string }) {
      renders.push(`${id}:${useIsRollingOff(id)}`);
      return null;
    }
    const probes = SYSTEMS.map((s) => <Probe key={s.id} id={s.id} />);
    const show = (rolling: boolean) =>
      act(() =>
        root.render(
          <RollOffProvider
            systems={SYSTEMS}
            connections={branch(rolling)}
            homeMapSystemId={HOME}
            pilotsHidden={false}
          >
            {probes}
          </RollOffProvider>,
        ),
      );
    show(false);
    renders.length = 0;
    show(true);
    expect(renders).toEqual(['3:true', '4:true']);
  });
});

describe('rolling badge tooltip', () => {
  const PILOTS = [pilot(10, '3'), pilot(11, '4', 2), pilot(12, '2')];

  it('counts the systems and the pilots in them', async () => {
    await render({ systems: SYSTEMS, connections: branch(true), presence: PILOTS });
    const text = await rollingTooltip();
    expect(text).toContain('do not jump this hole');
    expect(text).toContain('Cuts off 2 systems, 2 pilots in them');
  });

  it('says so when nobody is in them', async () => {
    await render({ systems: SYSTEMS, connections: branch(true), presence: [pilot(12, '2')] });
    expect(await rollingTooltip()).toContain('Cuts off 2 systems, no pilots in them');
  });

  it('uses the singular for one system and one pilot', async () => {
    await render({
      systems: SYSTEMS,
      connections: [hole('a', '1', '2'), hole('b', '2', '3'), hole('c', '3', '4', true)],
      presence: [pilot(10, '4')],
    });
    expect(await rollingTooltip()).toContain('Cuts off 1 system, 1 pilot in it');
  });

  it('leaves the pilot count out during Blackout', async () => {
    await render({
      systems: SYSTEMS,
      connections: branch(true),
      presence: PILOTS,
      blackout: RESTRICTED,
    });
    const text = await rollingTooltip();
    expect(text).toMatch(/Cuts off 2 systems$/);
  });

  it('keeps the pilot count for a viewer cleared through Blackout', async () => {
    await render({
      systems: SYSTEMS,
      connections: branch(true),
      presence: PILOTS,
      blackout: { ...RESTRICTED, cleared: true },
    });
    expect(await rollingTooltip()).toContain('Cuts off 2 systems, 2 pilots in them');
  });

  it('points at setting a Home when the map has none', async () => {
    await render({ systems: SYSTEMS, connections: branch(true), homeId: null });
    expect(marked()).toEqual([]);
    const text = await rollingTooltip();
    expect(text).toContain('do not jump this hole');
    expect(text).toContain('Set a Home system');
    expect(text).not.toContain('Cuts off');
  });

  it('claims nothing for a hole that cuts nothing off on its own', async () => {
    // 1 - 2 - 3 - 1, rolling on both holes out of Home: each alone leaves a way round.
    await render({
      systems: SYSTEMS.slice(0, 3),
      connections: [hole('a', '1', '2', true), hole('b', '2', '3'), hole('c', '3', '1', true)],
    });
    expect(marked()).toEqual(['2', '3']);
    const text = await rollingTooltip();
    expect(text).toContain('do not jump this hole');
    expect(text).not.toMatch(/Cuts off|Set a Home/);
  });
});
