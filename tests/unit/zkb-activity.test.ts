// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { weeklyActivity, ZkbHttpError, ZkbRateLimitError } from '@/lib/integrations/zkb';
import { ACTIVITY_GRID_HOURS, gridIndex } from '@/lib/map/activityGrid';

const SYSTEM = 31002222n;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function answer(body: unknown, init?: ResponseInit) {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const activityOf = (days: Record<string, unknown>) => ({
  type: 'solarSystemID',
  activity: { ...days, max: 99, days: DAYS },
});

/** The grid's hours that hold kills, as `[index, kills]`. */
async function busyHours() {
  const grid = await weeklyActivity('system', SYSTEM);
  expect(grid).toHaveLength(ACTIVITY_GRID_HOURS);
  return grid!.flatMap((kills, index) => (kills > 0 ? [[index, kills]] : []));
}

afterEach(() => vi.unstubAllGlobals());

describe('gridIndex', () => {
  it('runs from Sunday 00:00 to Saturday 23:00', () => {
    expect(gridIndex(0, 0)).toBe(0);
    expect(gridIndex(1, 0)).toBe(24);
    expect(gridIndex(6, 23)).toBe(ACTIVITY_GRID_HOURS - 1);
  });
});

describe('weeklyActivity', () => {
  it('asks for the entity by its type', async () => {
    const fetchMock = answer(activityOf({}));
    await weeklyActivity('system', SYSTEM);
    await weeklyActivity('corporation', 98000001n);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://zkillboard.com/api/stats/solarSystemID/31002222/kills/',
      'https://zkillboard.com/api/stats/corporationID/98000001/kills/',
    ]);
  });

  it('reads a full day sent as an array', async () => {
    answer(activityOf({ '1': Array.from({ length: 24 }, (_, hour) => hour + 1) }));
    expect(await busyHours()).toEqual(Array.from({ length: 24 }, (_, hour) => [24 + hour, hour + 1]));
  });

  it('reads a day whose only kills are in its first hours, sent as a short array', async () => {
    answer(activityOf({ '2': [4, 7] }));
    expect(await busyHours()).toEqual([
      [48, 4],
      [49, 7],
    ]);
  });

  it('reads a day sent as an object of the hours with kills', async () => {
    answer(activityOf({ '0': { '14': 1 }, '6': { '6': 1, '21': 2 } }));
    expect(await busyHours()).toEqual([
      [14, 1],
      [150, 1],
      [165, 2],
    ]);
  });

  it('counts missing days as zero', async () => {
    answer(activityOf({}));
    expect(await busyHours()).toEqual([]);
  });

  it('has no grid when the answer holds no activity', async () => {
    answer({ type: 'solarSystemID' });
    expect(await weeklyActivity('system', SYSTEM)).toBeNull();
  });

  it('has no grid for an entity zKillboard does not know, which it reports with status 200', async () => {
    answer({ error: 'Invalid type or id' });
    expect(await weeklyActivity('corporation', 98000001n)).toBeNull();
  });

  it('fails on any other error sent with status 200', async () => {
    answer({ error: 'Something broke' });
    await expect(weeklyActivity('system', SYSTEM)).rejects.toThrow('Something broke');
  });

  it.each([
    ['an hour past the end of the day', { '24': 1 }],
    ['a list longer than a day', Array.from({ length: 25 }, () => 1)],
    ['a count that is not a number', { '3': 'many' }],
  ])('fails on %s', async (_name, day) => {
    answer(activityOf({ '3': day }));
    await expect(weeklyActivity('system', SYSTEM)).rejects.toThrow();
  });

  it.each([420, 429])('reports status %i as a rate limit', async (status) => {
    answer({ error: 'slow down' }, { status, headers: { 'retry-after': '60' } });
    const failure = await weeklyActivity('system', SYSTEM).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ZkbRateLimitError);
    expect(failure).toMatchObject({ retryAfterSeconds: 60 });
  });

  it('reports other bad statuses as an HTTP error', async () => {
    answer({}, { status: 503 });
    await expect(weeklyActivity('system', SYSTEM)).rejects.toBeInstanceOf(ZkbHttpError);
  });
});
