// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/map/[mapId]/recent-kills/route';

const mocks = vi.hoisted(() => ({
  requireMapView: vi.fn(),
  recentMapKills: vi.fn(),
  latestMapKills: vi.fn(),
  iskDestroyedOnMap: vi.fn(),
  gangsOnMap: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ getSession: async () => null }));
vi.mock('@/app/api/map/utils', () => ({ requireMapView: mocks.requireMapView }));
vi.mock('@/lib/map/recentKills', () => ({
  recentMapKills: mocks.recentMapKills,
  latestMapKills: mocks.latestMapKills,
  iskDestroyedOnMap: mocks.iskDestroyedOnMap,
  gangsOnMap: mocks.gangsOnMap,
}));
vi.mock('@/lib/metrics/httpInstrumentation', () => ({
  withApiMetrics: (_route: string, handler: unknown) => handler,
}));

const get = (query = '') =>
  GET(new NextRequest(`http://localhost/api/map/7/recent-kills${query}`), {
    params: Promise.resolve({ mapId: '7' }),
  });

describe('GET /api/map/[mapId]/recent-kills', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireMapView.mockResolvedValue({ ok: true, mapId: 7n, characterId: 42n });
    mocks.recentMapKills.mockResolvedValue([]);
    mocks.latestMapKills.mockResolvedValue([]);
  });

  it('reads nothing for a viewer who cannot see the map', async () => {
    mocks.requireMapView.mockResolvedValue({ ok: false, status: 404, error: 'Map not found' });
    for (const query of ['', '?view=latest', '?view=value', '?view=gangs']) {
      expect((await get(query)).status).toBe(404);
    }
    expect(mocks.recentMapKills).not.toHaveBeenCalled();
    expect(mocks.latestMapKills).not.toHaveBeenCalled();
    expect(mocks.iskDestroyedOnMap).not.toHaveBeenCalled();
    expect(mocks.gangsOnMap).not.toHaveBeenCalled();
  });

  it("reads the last hour by default and each system's newest on request", async () => {
    await get();
    expect(mocks.recentMapKills).toHaveBeenCalledWith(7n);
    expect(mocks.latestMapKills).not.toHaveBeenCalled();
    await get('?view=latest');
    expect(mocks.latestMapKills).toHaveBeenCalledWith(7n);
  });

  it("answers the value view with each system's ISK destroyed", async () => {
    const rows = [{ systemId: 31000005, iskDestroyed: 1.5e9 }];
    mocks.iskDestroyedOnMap.mockResolvedValue(rows);
    const res = await get('?view=value');
    expect(mocks.iskDestroyedOnMap).toHaveBeenCalledWith(7n);
    expect(mocks.recentMapKills).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ ok: true, kills: rows });
  });

  it('answers the gangs view for the viewing character', async () => {
    const rows = [
      {
        systemId: 31000005,
        pilots: 15,
        lastAt: '2027-01-02T12:07:00.000Z',
        camps: [{ gate: 'Nourvukaiken', pilots: 12, lastAt: '2027-01-02T12:07:00.000Z' }],
      },
    ];
    mocks.gangsOnMap.mockResolvedValue(rows);
    const res = await get('?view=gangs');
    expect(mocks.gangsOnMap).toHaveBeenCalledWith(7n, 42n);
    expect(await res.json()).toEqual({ ok: true, kills: rows });
  });

  it.each(['week', 'toString', ''])('rejects the unknown view %j', async (view) => {
    expect((await get(`?view=${view}`)).status).toBe(400);
  });
});
