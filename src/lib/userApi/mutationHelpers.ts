import type { ActionResult } from '@/lib/map/mutations/core';
import type { UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

const ACCESS_LOST = "This token's owner can no longer view the map.";

const NOT_FOUND_HINT = /not found|does not belong|not on map/i;

/**
 * The linking account's main character id, or a refusal outcome when it is
 * missing.
 */
export function userApiMainCharacter(
  record: UserApiTokenRecord,
): bigint | Extract<UserApiMutationOutcome, { ok: false }> {
  const mainId = record.account.mainCharacterId;
  if (mainId === null) {
    return { ok: false, status: 403, code: 'access_lost', error: ACCESS_LOST };
  }
  return mainId;
}

export function userApiVia(record: UserApiTokenRecord): { client: string } | undefined {
  return record.token.client ? { client: record.token.client } : undefined;
}

export function userApiNotFound(): UserApiMutationOutcome {
  return { ok: false, status: 404, code: 'not_found', error: 'Not found.' };
}

/** Parse a dynamic-route id segment; malformed ids are treated as not found. */
export async function userApiPathId(
  ctx: { params: Promise<Record<string, string>> } | undefined,
  key: string,
): Promise<bigint | null> {
  if (!ctx) return null;
  const params = await ctx.params;
  const raw = params[key];
  if (raw === undefined || !/^\d+$/.test(raw)) return null;
  return BigInt(raw);
}

/** Fold a mutation helper result into the user API envelope. */
export function userApiActionResult(result: ActionResult<unknown>): UserApiMutationOutcome {
  if (result.ok) return { ok: true, data: result.data };
  if (NOT_FOUND_HINT.test(result.error)) return userApiNotFound();
  return { ok: false, status: 400, code: 'invalid_request', error: result.error };
}