import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDanger } from '@/components/map/useDanger';
import type { MapDanger, MapSystemNode } from '@/types';

const realtime = vi.hoisted(() => ({ listener: null as unknown as (env: unknown) => void }));
vi.mock('@/lib/realtime/useRealtime', () => ({
  useRealtimeEvents: (listener: (env: unknown) => void) => {
    realtime.listener = listener;
  },
}));

const SYSTEMS = [{ id: '1', systemId: 30002813 }] as unknown as MapSystemNode[];
const GANG = { systemId: 30002813, pilots: 4, lastAt: '2027-01-02T11:50:00.000Z', camps: [] };
const MINUTE = 60_000;

describe('useDanger', () => {
  let root: Root;
  let latest: MapDanger;
  const fetchMock = vi.fn();

  function Probe({ enabled }: { enabled: boolean }) {
    latest = useDanger('7', SYSTEMS, enabled);
    return null;
  }
  const render = (enabled: boolean) => act(async () => root.render(<Probe enabled={enabled} />));
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const notify = () =>
    realtime.listener({
      task: 'systemNotification',
      load: {
        mapId: 7,
        systemId: 30002813,
        kind: 'killmail',
        killmail: { killmailId: 1, shipTypeId: null, totalValue: null, href: 'x' },
      },
    });

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    vi.setSystemTime('2027-01-02T12:00:20Z');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => Response.json({ ok: true, kills: [GANG] }));
    vi.stubGlobal('fetch', fetchMock);
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks for the gangs only while enabled, also after a live kill', async () => {
    await render(false);
    notify();
    await wait(5 * MINUTE);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(latest.gangs).toEqual([]);

    await render(true);
    expect(fetchMock).toHaveBeenCalledWith('/api/map/7/recent-kills?view=gangs', expect.anything());
    expect(latest.gangs).toEqual([GANG]);
    notify();
    await wait(15_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('forgets the gangs once disabled, and drops a fetch that was due', async () => {
    await render(true);
    notify();
    await render(false);
    expect(latest.gangs).toEqual([]);
    await wait(5 * MINUTE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('follows the clock by the minute, and starts from the present when enabled again', async () => {
    const NOON = Date.parse('2027-01-02T12:00:00Z');
    await render(true);
    expect(latest.nowMs).toBe(NOON);
    await wait(MINUTE);
    expect(latest.nowMs).toBe(NOON + MINUTE);
    await render(false);
    await wait(60 * MINUTE);
    await render(true);
    expect(latest.nowMs).toBe(NOON + 61 * MINUTE);
  });
});
