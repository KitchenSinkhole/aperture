import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapApiToken } from '@/db/schema';
import { commitMapEvent } from '@/lib/map/mutations/core';
import { invalidateUserApiToken } from '@/lib/userApi/authorize';
import type { UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

/**
 * `DELETE /api/v1/token` — revoke the presented bearer token from the account
 * that owns it (`revoked_reason: creator`). No extra scope is required.
 */
export async function serveUserApiSelfRevoke(
  record: UserApiTokenRecord,
): Promise<UserApiMutationOutcome> {
  const tokenId = record.token.id;
  const mapId = record.map.id;
  const actorId = record.account.mainCharacterId;
  if (actorId === null) {
    return { ok: false, status: 403, code: 'access_lost', error: "This token's owner can no longer view the map." };
  }

  try {
    const eventId = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ label: apMapApiToken.label, revokedAt: apMapApiToken.revokedAt })
        .from(apMapApiToken)
        .where(eq(apMapApiToken.id, tokenId))
        .for('update', { of: [apMapApiToken] });
      if (!row || row.revokedAt !== null) return null;

      const committed = await commitMapEvent({
        tx,
        mapId,
        characterId: actorId,
        kind: 'api.token_revoked',
        mutate: async (innerTx) => {
          await innerTx
            .update(apMapApiToken)
            .set({
              revokedAt: new Date(),
              revokedReason: 'creator',
              revokedByCharacterId: actorId,
            })
            .where(eq(apMapApiToken.id, tokenId));
          return { tokenId: tokenId.toString(), label: row.label, reason: 'creator' as const };
        },
      });
      if (!committed.ok) throw new Error(committed.error);
      return committed.eventId;
    });
    if (eventId !== null) invalidateUserApiToken(tokenId);
    return { ok: true, data: {}, status: 204 };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      code: 'server_error',
      error: err instanceof Error ? err.message : 'Could not revoke token.',
    };
  }
}