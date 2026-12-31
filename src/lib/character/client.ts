import { requestJson } from '@/lib/http/fetchJson';

/**
 * Browser-side helpers for character-scoped side-effect actions that touch the
 * EVE client via ESI (not map mutations). Errors are surfaced as toasts by
 * `requestJson`; callers only branch on `ok` for the success path.
 */

/**
 * Replace the given character's in-game route with `destinationIds` (EVE
 * solar-system ids), in order. The character must belong to the signed-in user.
 */
export function setWaypointsOnServer(args: {
  characterId: number;
  destinationIds: number[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  return requestJson<{ ok: true }>('POST', '/api/character/waypoint', args);
}

/** Make `destinationId` the sole destination on the character's in-game route. */
export function setWaypointOnServer({
  characterId,
  destinationId,
}: {
  characterId: number;
  destinationId: number;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  return setWaypointsOnServer({ characterId, destinationIds: [destinationId] });
}
