import 'server-only';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import { getSession, assertCharacterOwnership } from '@/lib/session';
import {
  esiCall,
  EsiHttpError,
  EsiTokenError,
  EsiTokenTransientError,
} from '@/lib/esi/client';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';

/**
 * POST /api/character/waypoint — replace the autopilot route of one of the
 * signed-in user's own characters with the given systems, in order. Writes no map
 * event: this is a side-effect call into the EVE client via ESI, not a map
 * mutation.
 *
 * Requires the `esi-ui.write_waypoint.v1` scope. A token that predates the
 * scope (401/403) surfaces a re-login prompt rather than a generic failure.
 */

export const runtime = 'nodejs';

// A send is several ESI calls, so two overlapping ones for a character would build
// a route out of both. The depth cap bounds how long a request can wait.
const MAX_PENDING_SENDS = 3;
const characterQueues = new Map<number, { tail: Promise<unknown>; pending: number }>();

/** Runs `task` after the character's earlier sends; null when too many are waiting. */
function inCharacterOrder<T>(characterId: number, task: () => Promise<T>): Promise<T> | null {
  const queue = characterQueues.get(characterId) ?? { tail: Promise.resolve(), pending: 0 };
  if (queue.pending >= MAX_PENDING_SENDS) return null;
  characterQueues.set(characterId, queue);
  queue.pending += 1;
  const run = queue.tail.then(task);
  queue.tail = run
    .catch(() => {})
    .finally(() => {
      queue.pending -= 1;
      if (queue.pending === 0) characterQueues.delete(characterId);
    });
  return run;
}

const bodySchema = z.object({
  characterId: z.number().int().positive(),
  destinationIds: z.array(z.number().int().positive()).min(1).max(50),
});

export const POST = withApiMetrics('/api/character/waypoint', async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session?.characterId) {
    return Response.json({ ok: false, error: 'You must be signed in.' }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' },
      { status: 400 },
    );
  }

  const { characterId, destinationIds } = parsed.data;
  const owns = await assertCharacterOwnership(BigInt(characterId), session.userId);
  if (!owns) {
    return Response.json({ ok: false, error: 'That character is not yours.' }, { status: 403 });
  }

  return (
    inCharacterOrder(characterId, () => sendRoute(characterId, destinationIds)) ??
    Response.json(
      { ok: false, error: 'Waypoints are still being sent to that character. Try again shortly.' },
      { status: 429 },
    )
  );
});

async function sendRoute(characterId: number, destinationIds: number[]): Promise<Response> {
  let added = 0;
  try {
    // One at a time: the client's route is built in the order ESI receives these.
    for (const destinationId of destinationIds) {
      await esiCall('setWaypoint', {
        schema: z.null(),
        characterId: BigInt(characterId),
        query: {
          destination_id: destinationId,
          add_to_beginning: false,
          clear_other_waypoints: added === 0,
        },
      });
      added += 1;
    }
    return Response.json({ ok: true });
  } catch (err) {
    const { error, status } = describeFailure(err);
    const progress =
      added === 0 ? '' : `Only ${added} of ${destinationIds.length} waypoints were set. `;
    return Response.json({ ok: false, error: `${progress}${error}` }, { status });
  }
}

function describeFailure(err: unknown): { error: string; status: number } {
  if (err instanceof EsiTokenTransientError) {
    return { error: 'EVE services are temporarily unavailable. Try again shortly.', status: 503 };
  }
  if (
    err instanceof EsiTokenError ||
    (err instanceof EsiHttpError && (err.status === 401 || err.status === 403))
  ) {
    return { error: 'Sign out and back in to enable Set destination.', status: 400 };
  }
  return { error: 'Set destination is unavailable right now.', status: 502 };
}
