import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { db } from '@/db/client';
import { apMapSystem } from '@/db/schema';
import {
  esiCall,
  EsiHttpError,
  EsiTokenError,
  EsiTokenTransientError,
} from '@/lib/esi/client';
import { getLogger } from '@/lib/log/logger';
import { userApiMainCharacter } from './mutationHelpers';
import type { UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

const log = getLogger('server');

const bodySchema = z.object({
  destinationId: z.number().int().positive(),
});

/** `POST /api/v1/character/waypoint` — set the main character's autopilot destination. */
export async function serveUserApiWaypoint(
  request: NextRequest,
  record: UserApiTokenRecord,
): Promise<UserApiMutationOutcome> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, status: 400, code: 'invalid_request', error: 'Invalid JSON.' };
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: parsed.error.issues[0]?.message ?? 'Invalid input.',
    };
  }

  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const [onMap] = await db
    .select({ id: apMapSystem.id })
    .from(apMapSystem)
    .where(
      and(
        eq(apMapSystem.mapId, record.map.id),
        eq(apMapSystem.systemId, parsed.data.destinationId),
        eq(apMapSystem.visible, true),
      ),
    )
    .limit(1);
  if (!onMap) {
    return {
      ok: false,
      status: 400,
      code: 'system_not_on_map',
      error: 'That solar system is not on this map.',
    };
  }

  try {
    await esiCall('setWaypoint', {
      schema: z.null(),
      characterId,
      query: {
        destination_id: parsed.data.destinationId,
        add_to_beginning: false,
        clear_other_waypoints: true,
      },
    });
    log.info('user API waypoint set', {
      mapId: record.map.id.toString(),
      characterId: characterId.toString(),
      destinationId: parsed.data.destinationId,
      client: record.token.client,
    });
    return { ok: true, data: { destinationId: parsed.data.destinationId } };
  } catch (err) {
    if (err instanceof EsiTokenTransientError) {
      return {
        ok: false,
        status: 503,
        code: 'server_error',
        error: 'EVE services are temporarily unavailable. Try again shortly.',
      };
    }
    if (
      err instanceof EsiTokenError ||
      (err instanceof EsiHttpError && (err.status === 401 || err.status === 403))
    ) {
      return {
        ok: false,
        status: 403,
        code: 'esi_scope_missing',
        error:
          'This account’s main character needs the in-game waypoint scope. Sign out and back in to grant it.',
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'server_error',
      error: 'Set destination is unavailable right now.',
    };
  }
}