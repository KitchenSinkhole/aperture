import 'server-only';
import { and, eq, gt, isNotNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapApiToken } from '@/db/schema';
import { commitMapEvent } from '@/lib/map/mutations/core';
import { effectiveUserApiScopes, invalidateUserApiToken } from '@/lib/userApi/authorize';
import { mintMapApiTokenInTx, USER_API_DEFAULT_MINT_EXPIRY_DAYS } from '@/lib/userApi/mint';
import { userApiMintErrorOutcome } from '@/lib/userApi/mintErrors';
import { userApiVia } from '@/lib/userApi/mutationHelpers';
import { generateUserApiToken } from '@/lib/userApi/token';
import { apertureConfig } from '../../../aperture.config';
import type { UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

const DAY_MS = 86_400_000;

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
  const client = record.token.client;
  const now = Date.now();
  const windowStart = new Date(now - apertureConfig.USER_API_TOKEN_ROTATE_MIN_INTERVAL_MS);
  const [recentRotate] = await db
    .select({ id: apMapApiToken.id })
    .from(apMapApiToken)
    .where(
      and(
        eq(apMapApiToken.userId, record.account.userId),
        eq(apMapApiToken.mapId, record.map.id),
        eq(apMapApiToken.client, client),
        isNotNull(apMapApiToken.rotatedFromTokenId),
        gt(apMapApiToken.createdAt, windowStart),
      ),
    )
    .limit(1);
  if (recentRotate) {
    const [anchor] = await db
      .select({ createdAt: apMapApiToken.createdAt })
      .from(apMapApiToken)
      .where(eq(apMapApiToken.id, recentRotate.id))
      .limit(1);
    const elapsed = anchor ? now - anchor.createdAt.getTime() : 0;
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      error: 'This token was rotated recently. Wait before rotating again.',
      retryAfterSec: Math.max(
        1,
        Math.ceil((apertureConfig.USER_API_TOKEN_ROTATE_MIN_INTERVAL_MS - elapsed) / 1000),
      ),
    };
  }

  const mintScopes = effectiveUserApiScopes(record);
  const { token, hash, prefix } = generateUserApiToken();
  const expiresAt = new Date(now + USER_API_DEFAULT_MINT_EXPIRY_DAYS * DAY_MS);
  const via = userApiVia(record);

  try {
    await db.transaction(async (tx) => {
      const [old] = await tx
        .select({
          id: apMapApiToken.id,
          label: apMapApiToken.label,
          client: apMapApiToken.client,
          userId: apMapApiToken.userId,
          mapId: apMapApiToken.mapId,
          revokedAt: apMapApiToken.revokedAt,
        })
        .from(apMapApiToken)
        .where(eq(apMapApiToken.id, record.token.id))
        .for('update');
      if (!old || old.revokedAt !== null) throw new Error('invalid_token');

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
              scopes: mintScopes,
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
            scopes: mintScopes,
            expiresAt: expiresAt.toISOString(),
          };
        },
      });
      if (!created.ok) throw new Error(created.error);
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'invalid_token') {
      return {
        ok: false,
        status: 401,
        code: 'invalid_token',
        error: 'The bearer token is missing, malformed, unknown, revoked or expired.',
      };
    }
    const mapped = userApiMintErrorOutcome(msg);
    if (mapped) return mapped;
    if (msg) {
      return { ok: false, status: 400, code: 'invalid_request', error: msg };
    }
    return {
      ok: false,
      status: 500,
      code: 'server_error',
      error: 'The server failed to build this response. Retry later.',
    };
  }

  invalidateUserApiToken(record.token.id);

  return {
    ok: true,
    data: {
      token,
      mapId: record.map.id.toString(),
      scopes: mintScopes,
      expiresAt: expiresAt.toISOString(),
    },
  };
}