import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useHunting } from '@/components/map/useHunting';
import type { MapHunting, MapSystemNode } from '@/types';

const on = (...systemIds: number[]) =>
  systemIds.map((systemId) => ({ id: String(systemId), systemId }) as unknown as MapSystemNode);

describe('useHunting', () => {
  let root: Root;
  let latest: MapHunting | null;
  const fetchMock = vi.fn();

  function Probe({ systems, enabled }: { systems: MapSystemNode[]; enabled: boolean }) {
    latest = useHunting('7', systems, enabled);
    return null;
  }
  const render = (systems: MapSystemNode[], enabled = true) =>
    act(async () => root.render(<Probe systems={systems} enabled={enabled} />));
  const answer = (hour: string) =>
    fetchMock.mockImplementation(async () =>
      Response.json({ ok: true, hunting: { hour, systems: [] } }),
    );

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    answer('first');
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('fetches only while enabled, and forgets the answer once disabled', async () => {
    await render(on(1), false);
    expect(fetchMock).not.toHaveBeenCalled();
    await render(on(1));
    expect(fetchMock).toHaveBeenCalledWith('/api/map/7/hunting', expect.anything());
    expect(latest?.hour).toBe('first');
    await render(on(1), false);
    expect(latest).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(300_000)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refetches every minute, keeping the last answer when that fails', async () => {
    await render(on(1));
    answer('second');
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(latest?.hour).toBe('second');
    fetchMock.mockRejectedValue(new Error('offline'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(latest?.hour).toBe('second');
  });

  it('refetches when a system joins the map, but not when systems are reordered', async () => {
    await render(on(1, 2));
    await render(on(2, 1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await render(on(2, 1, 3));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
