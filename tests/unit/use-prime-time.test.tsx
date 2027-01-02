import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePrimeTime, usePrimeTimeChoice } from '@/components/map/usePrimeTime';
import type { MapSystemActivity, MapSystemNode, PrimeTimeChoice } from '@/types';

describe('prime time hooks', () => {
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    root = createRoot(document.createElement('div'));
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  describe('usePrimeTime', () => {
    let latest: MapSystemActivity[] | null;
    const fetchMock = vi.fn();
    const on = (...systemIds: number[]) =>
      systemIds.map((systemId) => ({ id: String(systemId), systemId }) as unknown as MapSystemNode);

    function Probe({ systems, enabled }: { systems: MapSystemNode[]; enabled: boolean }) {
      latest = usePrimeTime('7', systems, enabled);
      return null;
    }
    const render = (systems: MapSystemNode[], enabled = true) =>
      act(async () => root.render(<Probe systems={systems} enabled={enabled} />));
    const answer = (...systemIds: number[]) =>
      fetchMock.mockImplementation(async () =>
        Response.json({
          ok: true,
          systems: systemIds.map((systemId) => ({ systemId, status: 'notFetched' })),
        }),
      );
    const answered = () => latest?.map((row) => row.systemId);

    beforeEach(() => {
      fetchMock.mockReset();
      vi.stubGlobal('fetch', fetchMock);
      answer(1);
    });

    it('fetches only while enabled, and forgets the answer once disabled', async () => {
      await render(on(1), false);
      expect(fetchMock).not.toHaveBeenCalled();
      await render(on(1));
      expect(fetchMock).toHaveBeenCalledWith('/api/map/7/prime-time', expect.anything());
      expect(answered()).toEqual([1]);
      await render(on(1), false);
      expect(latest).toBeNull();
      await advance(3_600_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('refetches every five minutes, keeping the last answer when that fails', async () => {
      await render(on(1));
      answer(2);
      await advance(299_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await advance(1_000);
      expect(answered()).toEqual([2]);
      fetchMock.mockRejectedValue(new Error('offline'));
      await advance(300_000);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(answered()).toEqual([2]);
    });

    it('refetches when a system joins the map, but not when systems are reordered', async () => {
      await render(on(1, 2));
      await render(on(2, 1));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await render(on(2, 1, 3));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('usePrimeTimeChoice', () => {
    let latest: PrimeTimeChoice;

    function Probe({ active }: { active: boolean }) {
      latest = usePrimeTimeChoice(active);
      return null;
    }
    const render = (active = true) => act(async () => root.render(<Probe active={active} />));
    const SATURDAY = 6;
    const SUNDAY = 0;

    // A Saturday.
    beforeEach(() => void vi.setSystemTime('2027-01-02T22:59:30Z'));

    it('moves on with the hour, and into the next day, while at "Now"', async () => {
      await render();
      expect(latest).toMatchObject({ at: { weekday: SATURDAY, hour: 22 }, isNow: true });
      await advance(29_000);
      expect(latest.at.hour).toBe(22);
      await advance(1_000);
      expect(latest).toMatchObject({ at: { weekday: SATURDAY, hour: 23 }, isNow: true });
      await advance(3_600_000);
      expect(latest).toMatchObject({ at: { weekday: SUNDAY, hour: 0 }, isNow: true });
    });

    it('keeps a chosen time until sent back to "Now"', async () => {
      await render();
      act(() => latest.choose({ weekday: 3, hour: 19 }));
      await advance(3 * 3_600_000);
      expect(latest).toMatchObject({ at: { weekday: 3, hour: 19 }, isNow: false });
      act(() => latest.choose(null));
      expect(latest).toMatchObject({ at: { weekday: SUNDAY, hour: 1 }, isNow: true });
    });

    it('keeps the current hour too once it is chosen', async () => {
      await render();
      act(() => latest.choose({ weekday: SATURDAY, hour: 22 }));
      await advance(3_600_000);
      expect(latest).toMatchObject({ at: { weekday: SATURDAY, hour: 22 }, isNow: false });
    });

    it('starts at "Now" again after the heatmap was off', async () => {
      await render();
      act(() => latest.choose({ weekday: 3, hour: 19 }));
      await render(false);
      await advance(3_600_000);
      await render();
      expect(latest).toMatchObject({ at: { weekday: SATURDAY, hour: 23 }, isNow: true });
    });
  });
});
