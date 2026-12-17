import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapApiToken } from '@/db/schema';
import { commitMapEvent } from '@/lib/map/mutations/core';
import { invalidateUserApiToken } from '@/lib/userApi/authorize';
import { mintMapApiTokenInTx, USER_API_DEFAULT_MINT_EXPIRY_DAYS } from '@/lib/userApi/mint';
import { userApiVia } from '@/lib/userApi/mutationHelpers';
import { generateUserApiToken } from '@/lib/userApi/token';
import { apertureConfig } from '../../../aperture.config';
import type { UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

const DAY_MS = 86_400_000;

declare global {
  var __apertureUserApiLastRotate: Map<string, number> | undefined;
}

const lastRotate: Map<string, number> = globalThis.__apertureUserApiLastRotate ?? new Map();
globalThis.__apertureUserApiLastRotate = lastRotate;

/**
 * `POST /api/v1/token/rotate` — issues a new bearer token with the same map,
 * scopes, label and client, revoking the presented token in the same transaction.
 */
export async function serveUserApiTokenRotate(
  record: UserApiTokenRecord,
): Promise<UserApiMutationOutcome> {
  if (record.token.client === null) {
    return {
      ok: false,
      status: 403,
      code: 'invalid_request',
      error: 'Only device-linked app tokens may be rotated. Create a new manual token instead.',
    };
  }
  const actorId = record.account.mainCharacterId;
  if (actorId === null) {
    return { ok: false, status: 403, code: 'access_lost', error: "This token's owner can no longer view the map." };
  }
  const key = record.token.id.toString();
  const now = Date.now();
  const prev = lastRotate.get(key);
  if (prev !== undefined && now - prev < apertureConfig.USER_API_TOKEN_ROTATE_MIN_INTERVAL_MS) {
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      error: 'This token was rotated recently. Wait before rotating again.',
      retryAfterSec: Math.ceil(
        (apertureConfig.USER_API_TOKEN_ROTATE_MIN_INTERVAL_MS - (now - prev)) / 1000,
      ),
    };
  }

  const { token, hash, prefix } = generateUserApiToken();
  const expiresAt = new Date(now + USER_API_DEFAULT_MINT_EXPIRY_DAYS * DAY_MS);
  const via = userApiVia(record);

  try {
    await db.transaction(async (tx) => {
      const [old] = await tx
        .select({
          id: apMapApiToken.id,
          label: apMapApiToken.label,
          scopes: apMapApiToken.scopes,
          client: apMapApiToken.client,
          userId: apMapApiToken.userId,
          mapId: apMapApiToken.mapId,
          revokedAt: apMapApiToken.revokedAt,
        })
        .from(apMapApiToken)
        .where(eq(apMapApiToken.id, record.token.id))
        .for('update');
      if (!old || old.revokedAt !== null) throw new Error('invalid');

      const revoked = await commitMapEvent({
        tx,
        mapId: old.mapId,
        characterId: actorId,
        kind: 'api.token_revoked',
        via,
        mutate: async (innerTx) => {
          await innerTx
            .update(apMapApiToken)
            .set({
              revokedAt: new Date(now),
              revokedReason: 'creator',
              revokedByCharacterId: actorId,
            })
            .where(eq(apMapApiToken.id, old.id));
          return { tokenId: old.id.toString(), label: old.label, reason: 'creator' as const };
        },
      });
      if (!revoked.ok) throw new Error(revoked.error);

      const created = await commitMapEvent({
        tx,
        mapId: old.mapId,
        characterId: actorId,
        kind: 'api.token_created',
        via,
        mutate: async (innerTx) => {
          const minted = await mintMapApiTokenInTx(
            innerTx,
            {
              mapId: old.mapId,
              userId: old.userId,
              label: old.label,
              scopes: old.scopes,
              expiresAt,
              hash,
              prefix,
              client: old.client,
            },
            new Date(now),
          );
          await innerTx
            .update(apMapApiToken)
            .set({ rotatedFromTokenId: old.id })
            .where(eq(apMapApiToken.id, BigInt(minted.tokenId)));
          return {
            tokenId: minted.tokenId,
            label: old.label,
            scopes: old.scopes,
            expiresAt: expiresAt.toISOString(),
          };
        },
      });
      if (!created.ok) throw new Error(created.error);
    });
  } catch {
    return { ok: false, status: 401, code: 'invalid_token', error: 'The bearer token is missing, malformed, unknown, revoked or expired.' };
  }

  lastRotate.set(key, now);
  invalidateUserApiToken(record.token.id);

  return {
    ok: true,
    data: {
      token,
      mapId: record.map.id.toString(),
      scopes: record.token.scopes,
      expiresAt: expiresAt.toISOString(),
    },
  };
}