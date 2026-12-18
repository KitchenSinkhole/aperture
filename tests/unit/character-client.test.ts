import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/http/fetchJson', () => ({ requestJson: vi.fn() }));

import { setWaypointOnServer } from '@/lib/character/client';
import { requestJson } from '@/lib/http/fetchJson';

describe('setWaypointOnServer', () => {
  it('posts the single system as a one-item list', async () => {
    await setWaypointOnServer({ characterId: 7, destinationId: 30 });
    expect(requestJson).toHaveBeenCalledWith('POST', '/api/character/waypoint', {
      characterId: 7,
      destinationIds: [30],
    });
  });
});
