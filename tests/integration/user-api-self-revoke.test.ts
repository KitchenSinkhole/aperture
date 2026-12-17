// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apCorporation,
  apInstance,
  apInstanceOwner,
  apMap,
  apMapApiToken,
  apUser,
} from '@/db/schema';
import { DELETE as tokenDELETE } from '@/app/api/v1/token/route';
import { mintMapApiTokenForAccount } from '@/lib/userApi/mint';
import { hashUserApiToken } from '@/lib/userApi/token';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97349301n;
const MAIN = 97349311n;
const MAP_NAME = 'Self Revoke Map';

describe.skipIf(!run)('DELETE /api/v1/token self-revoke', () => {
  let userId = 0;
  let mapId = 0n;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapApiToken);
    const maps = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, MAP_NAME));
    for (const m of maps) {
      await db.delete(apMap).where(eq(apMap.id, m.id));
    }
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));
    await db
      .delete(apInstanceOwner)
      .where(and(eq(apInstanceOwner.principalKind, 'corporation'), eq(apInstanceOwner.principalId, CORP)));
    await db.delete(apCorporation).where(eq(apCorporation.id, CORP));

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db
      .insert(apInstanceOwner)
      .values({ principalKind: 'corporation', principalId: CORP })
      .onConflictDoNothing();
    await db
      .insert(apCorporation)
      .values({ id: CORP, name: 'Self Revoke Corp' })
      .onConflictDoUpdate({ target: apCorporation.id, set: { name: 'Self Revoke Corp' } });
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db
      .insert(apCharacter)
      .values({
        id: MAIN,
        userId,
        name: 'Self Revoke Main',
        ownerHash: 'self-revoke-hash',
        authzLevel: 'member',
        corporationId: CORP,
        allianceId: null,
        status: 'active',
      })
      .onConflictDoUpdate({
        target: apCharacter.id,
        set: { userId, corporationId: CORP, status: 'active' },
      });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    const [map] = await db
      .insert(apMap)
      .values({
        name: MAP_NAME,
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['map'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  async function bearerDelete(token: string) {
    return tokenDELETE(
      new NextRequest('http://localhost/api/v1/token', {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': '203.0.113.50' },
      }),
      { params: Promise.resolve({}) },
    );
  }

  it('revokes only the calling token', async () => {
    const a = await mintMapApiTokenForAccount({
      mapId,
      userId,
      actorCharacterId: MAIN,
      label: 'A',
      scopes: ['map'],
      expiresInDays: 90,
    });
    const b = await mintMapApiTokenForAccount({
      mapId,
      userId,
      actorCharacterId: MAIN,
      label: 'B',
      scopes: ['map'],
      expiresInDays: 90,
    });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;

    const del = await bearerDelete(a.token);
    expect(del.status).toBe(204);

    const again = await bearerDelete(a.token);
    expect(again.status).toBe(401);

    const hashB = hashUserApiToken(b.token);
    const [rowB] = await db
      .select({ revokedAt: apMapApiToken.revokedAt })
      .from(apMapApiToken)
      .where(eq(apMapApiToken.tokenHash, hashB));
    expect(rowB?.revokedAt).toBeNull();
  });
});