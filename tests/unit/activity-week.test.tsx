import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SystemKillboardModule } from '@/components/sidebar/SystemKillboardModule';
import { gridIndex } from '@/lib/map/activityGrid';
import type { MapSystemActivity, MapSystemNode } from '@/types';

const SYSTEM = { id: '1', systemId: 31002222, name: 'J123456' } as unknown as MapSystemNode;
const FRIDAY = 5;
const SATURDAY = 6;

/** Kills at 18:00 to 22:00 on every weekday, most of them on Friday at 20:00. */
const evenings = () => {
  const grid = new Array<number>(168).fill(0);
  for (let weekday = 0; weekday < 7; weekday++) {
    for (const hour of [18, 19, 20, 21]) grid[gridIndex(weekday, hour)] = 10;
  }
  grid[gridIndex(FRIDAY, 20)] = 40;
  return grid;
};
const ready = (...corporations: string[]): MapSystemActivity => ({
  systemId: SYSTEM.systemId,
  status: 'ready',
  grid: evenings(),
  corporations,
});

describe("a system's usual week in the killboard panel", () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    // A Friday.
    vi.setSystemTime('2027-01-01T20:30:00Z');
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => Response.json({ ok: true, kills: [] }));
    vi.stubGlobal('fetch', fetchMock);
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const show = (activity: MapSystemActivity | null, system: MapSystemNode | null = SYSTEM) =>
    act(async () => root.render(<SystemKillboardModule system={system} activity={activity} />));
  const week = () => container.querySelector('section[aria-label="Usual week"]');
  const image = () => container.querySelector('[role="img"]');
  const cell = (weekday: number, hour: number) =>
    container.querySelector<HTMLElement>(`[data-hour="${gridIndex(weekday, hour)}"]`)!;
  const outlined = () =>
    Array.from(container.querySelectorAll<HTMLElement>('[data-now]'), (el) =>
      Number(el.dataset.hour),
    );

  it('shades every hour of the week, busier ones more strongly', async () => {
    await show(ready());
    expect(container.querySelectorAll('[data-hour]')).toHaveLength(168);
    const strength = (weekday: number, hour: number) =>
      Number(/ (\d+)%, var/.exec(cell(weekday, hour).style.background)![1]);
    expect(strength(FRIDAY, 20)).toBe(100);
    expect(strength(FRIDAY, 5)).toBe(0);
    expect(strength(2, 20)).toBeGreaterThan(strength(FRIDAY, 5));
    expect(strength(2, 20)).toBeLessThan(100);
    expect(week()!.textContent).toContain('Usually busiest 18:00 to 22:00 EVE');
  });

  it('outlines the current hour, and moves on with the clock', async () => {
    await show(ready());
    expect(outlined()).toEqual([gridIndex(FRIDAY, 20)]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(4 * 3_600_000)));
    expect(outlined()).toEqual([gridIndex(SATURDAY, 0)]);
  });

  it('describes the grid to screen readers', async () => {
    await show(ready());
    expect(image()!.getAttribute('aria-label')).toBe(
      'Activity by weekday and hour, EVE time. Peak on Friday 20:00. Now, Friday 20:00, usually at 100% of the peak.',
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(9 * 3_600_000)));
    expect(image()!.getAttribute('aria-label')).toContain(
      'Now, Saturday 05:00, usually at 0% of the peak.',
    );
  });

  it('names where the kills are from', async () => {
    await show(ready());
    expect(week()!.textContent).toContain('Based on kills in this system, last 90 days or so');
    await show(ready('Alpha Corp'));
    expect(week()!.textContent).toContain('Based on kills by Alpha Corp, last 90 days or so');
    await show(ready('Alpha Corp', 'Beta Corp', 'Gamma Corp'));
    expect(week()!.textContent).toContain('Based on kills by Alpha Corp, Beta Corp and Gamma Corp,');
  });

  it.each([
    ['too few kills', { systemId: SYSTEM.systemId, status: 'tooFewKills' }, 'Too few kills'],
    ['a week not fetched yet', { systemId: SYSTEM.systemId, status: 'notFetched' }, 'not been fetched yet'],
    ['no answer yet', null, 'Loading weekly activity…'],
  ] as const)('says so in place of the grid with %s', async (_, activity, text) => {
    await show(activity);
    expect(week()!.textContent).toContain(text);
    expect(week()!.textContent).not.toContain('busiest');
    expect(image()).toBeNull();
  });

  it('stays up when the kill feed fails', async () => {
    fetchMock.mockImplementation(async () => Response.json({ ok: false, error: 'zKillboard is down' }));
    await show(ready());
    expect(container.textContent).toContain('zKillboard is down');
    expect(image()).not.toBeNull();
  });

  it('is absent without a selected system', async () => {
    await show(null, null);
    expect(week()).toBeNull();
    expect(container.textContent).toContain('Select a system');
  });
});
