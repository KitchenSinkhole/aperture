// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/map/[mapId]/hunting/route';

const mocks = vi.hoisted(() => ({ requireMapView: vi.fn(), huntingOnMap: vi.fn() }));
vi.mock('@/lib/session', () => ({ getSession: async () => null }));
vi.mock('@/app/api/map/utils', () => ({ requireMapView: mocks.requireMapView }));
vi.mock('@/lib/map/hunting', () => ({ huntingOnMap: mocks.huntingOnMap }));
vi.mock('@/lib/metrics/httpInstrumentation', () => ({
  withApiMetrics: (_route: string, handler: unknown) => handler,
}));

const get = () =>
  GET(new NextRequest('http://localhost/api/map/7/hunting'), {
    params: Promise.resolve({ mapId: '7' }),
  });

describe('GET /api/map/[mapId]/hunting', () => {
  beforeEach(() => vi.resetAllMocks());

  it('reads nothing for a viewer who cannot see the map', async () => {
    mocks.requireMapView.mockResolvedValue({ ok: false, status: 404, error: 'Map not found' });
    expect((await get()).status).toBe(404);
    expect(mocks.huntingOnMap).not.toHaveBeenCalled();
  });

  it("answers with the map's hunting", async () => {
    const hunting = {
      hour: '2027-01-02T12:00:00.000Z',
      systems: [{ systemId: 30000142, score: 0, targets: [] }],
    };
    mocks.requireMapView.mockResolvedValue({ ok: true, mapId: 7n, characterId: 42n });
    mocks.huntingOnMap.mockResolvedValue(hunting);
    const res = await get();
    expect(mocks.huntingOnMap).toHaveBeenCalledWith(7n);
    expect(await res.json()).toEqual({ ok: true, hunting });
  });
});
