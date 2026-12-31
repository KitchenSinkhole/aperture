import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

vi.mock('@/lib/session', () => ({ getSession: vi.fn(), assertCharacterOwnership: vi.fn() }));
vi.mock('@/lib/esi/client', () => {
  class EsiHttpError extends Error {
    constructor(public status = 500) {
      super();
    }
  }
  class EsiTokenError extends Error {}
  class EsiTokenTransientError extends Error {}
  return { esiCall: vi.fn(), EsiHttpError, EsiTokenError, EsiTokenTransientError };
});
vi.mock('@/lib/metrics/httpInstrumentation', () => ({
  withApiMetrics: (_path: string, handler: unknown) => handler,
}));

import { POST } from '@/app/api/character/waypoint/route';
import { esiCall, EsiHttpError, EsiTokenError, EsiTokenTransientError } from '@/lib/esi/client';
import { assertCharacterOwnership, getSession } from '@/lib/session';

const mockEsi = vi.mocked(esiCall);

const post = (body: unknown) =>
  (POST as unknown as (request: NextRequest) => Promise<Response>)(
    new Request('http://localhost/api/character/waypoint', {
      method: 'POST',
      body: JSON.stringify(body),
    }) as NextRequest,
  );

const sentQueries = () => mockEsi.mock.calls.map((call) => (call[1] as { query: unknown }).query);

describe('POST /api/character/waypoint', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getSession).mockResolvedValue({ characterId: 1, userId: 1n } as never);
    vi.mocked(assertCharacterOwnership).mockResolvedValue(true as never);
    mockEsi.mockResolvedValue(null as never);
  });

  it('sends the systems in order, clearing the route on the first only', async () => {
    const res = await post({ characterId: 7, destinationIds: [10, 20, 30] });
    expect(await res.json()).toEqual({ ok: true });
    expect(sentQueries()).toEqual([
      { destination_id: 10, add_to_beginning: false, clear_other_waypoints: true },
      { destination_id: 20, add_to_beginning: false, clear_other_waypoints: false },
      { destination_id: 30, add_to_beginning: false, clear_other_waypoints: false },
    ]);
  });

  it('stops at the first failure and says how many were set', async () => {
    mockEsi.mockResolvedValueOnce(null as never).mockRejectedValueOnce(new Error('boom'));
    const res = await post({ characterId: 7, destinationIds: [10, 20, 30] });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe(
      'Only 1 of 3 waypoints were set. Set destination is unavailable right now.',
    );
    expect(mockEsi).toHaveBeenCalledTimes(2);
  });

  it('finishes one send for a character before starting the next', async () => {
    const release: Array<() => void> = [];
    mockEsi.mockImplementation(
      () => new Promise((resolve) => release.push(() => resolve(null as never))),
    );
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

    const first = post({ characterId: 7, destinationIds: [10, 20] });
    const second = post({ characterId: 7, destinationIds: [30, 40] });
    for (let i = 0; i < 4; i++) {
      await flush();
      expect(mockEsi).toHaveBeenCalledTimes(i + 1);
      release[i]!();
    }
    await Promise.all([first, second]);

    expect(sentQueries()).toMatchObject([
      { destination_id: 10, clear_other_waypoints: true },
      { destination_id: 20, clear_other_waypoints: false },
      { destination_id: 30, clear_other_waypoints: true },
      { destination_id: 40, clear_other_waypoints: false },
    ]);
  });

  it('does not make one character wait for another', async () => {
    mockEsi.mockReturnValueOnce(new Promise(() => {}) as never);
    void post({ characterId: 8, destinationIds: [10] });
    const res = await post({ characterId: 9, destinationIds: [20] });
    expect(res.status).toBe(200);
  });

  it('runs the next send after a failed one', async () => {
    mockEsi.mockRejectedValueOnce(new Error('boom'));
    const [failed, next] = await Promise.all([
      post({ characterId: 7, destinationIds: [10] }),
      post({ characterId: 7, destinationIds: [20] }),
    ]);
    expect(failed.status).toBe(502);
    expect(next.status).toBe(200);
  });

  it('asks for a fresh login when the token is unusable', async () => {
    mockEsi.mockRejectedValueOnce(new (EsiTokenError as unknown as new () => Error)());
    const res = await post({ characterId: 7, destinationIds: [10] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Sign out and back in to enable Set destination.');
  });

  const failures = {
    unauthorised: () => new (EsiHttpError as unknown as new (s: number) => Error)(401),
    forbidden: () => new (EsiHttpError as unknown as new (s: number) => Error)(403),
    transient: () => new (EsiTokenTransientError as unknown as new () => Error)(),
  };

  it.each([
    ['unauthorised', 400, 'Sign out and back in to enable Set destination.'],
    ['forbidden', 400, 'Sign out and back in to enable Set destination.'],
    ['transient', 503, 'EVE services are temporarily unavailable. Try again shortly.'],
  ] as const)('maps an %s failure, keeping the progress note', async (kind, status, message) => {
    mockEsi.mockResolvedValueOnce(null as never).mockRejectedValueOnce(failures[kind]());
    const res = await post({ characterId: 7, destinationIds: [10, 20] });
    expect(res.status).toBe(status);
    expect((await res.json()).error).toBe(`Only 1 of 2 waypoints were set. ${message}`);
  });

  it('refuses a send once three are already pending for a character', async () => {
    const release: Array<() => void> = [];
    mockEsi.mockImplementation(
      () => new Promise((resolve) => release.push(() => resolve(null as never))),
    );
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const body = { characterId: 6, destinationIds: [10] };

    const pending = [post(body), post(body), post(body)];
    await flush();
    expect((await post(body)).status).toBe(429);

    for (let i = 0; i < pending.length; i++) {
      await flush();
      release[i]!();
    }
    expect((await Promise.all(pending)).map((r) => r.status)).toEqual([200, 200, 200]);
    expect(mockEsi).toHaveBeenCalledTimes(3);
  });

  it.each([[[]], [Array.from({ length: 51 }, (_, i) => i + 1)]])(
    'rejects an empty or oversized list',
    async (destinationIds) => {
      const res = await post({ characterId: 7, destinationIds });
      expect(res.status).toBe(400);
      expect(mockEsi).not.toHaveBeenCalled();
    },
  );

  it("refuses another user's character", async () => {
    vi.mocked(assertCharacterOwnership).mockResolvedValue(false as never);
    const res = await post({ characterId: 7, destinationIds: [10] });
    expect(res.status).toBe(403);
    expect(mockEsi).not.toHaveBeenCalled();
  });
});
