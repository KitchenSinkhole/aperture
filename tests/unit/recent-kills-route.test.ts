// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from '@/app/api/map/[mapId]/recent-kills/route';

const mocks = vi.hoisted(() => ({
  requireMapView: vi.fn(),
  recentMapKills: vi.fn(),
  latestMapKills: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ getSession: async () => null }));
vi.mock('@/app/api/map/utils', () => ({ requireMapView: mocks.requireMapView }));
vi.mock('@/lib/map/recentKills', () => ({
  recentMapKills: mocks.recentMapKills,
  latestMapKills: mocks.latestMapKills,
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
    mocks.requireMapView.mockResolvedValue({ ok: true, mapId: 7n });
    mocks.recentMapKills.mockResolvedValue([]);
    mocks.latestMapKills.mockResolvedValue([]);
  });

  it('reads nothing for a viewer who cannot see the map', async () => {
    mocks.requireMapView.mockResolvedValue({ ok: false, status: 404, error: 'Map not found' });
    expect((await get()).status).toBe(404);
    expect(mocks.recentMapKills).not.toHaveBeenCalled();
    expect(mocks.latestMapKills).not.toHaveBeenCalled();
  });

  it("reads the last hour by default and each system's newest on request", async () => {
    await get();
    expect(mocks.recentMapKills).toHaveBeenCalledWith(7n);
    expect(mocks.latestMapKills).not.toHaveBeenCalled();
    await get('?view=latest');
    expect(mocks.latestMapKills).toHaveBeenCalledWith(7n);
  });

  it('rejects an unknown view', async () => {
    expect((await get('?view=week')).status).toBe(400);
  });
});
