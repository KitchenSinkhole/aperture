// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { NextRequest } from 'next/server';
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
import { GET as syncGet } from '@/app/api/v1/sync/route';
import { generateUserApiToken } from '@/lib/userApi/token';
import { clearUserApiAuthCache } from '@/lib/userApi/authorize';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97419001n;
const MAIN = 97410001n;

let userId = 0;

function mkChar(id: bigint, corporationId: bigint) {
  return {
    id,
    userId,
    name: `Sync ${id.toString()}`,
    ownerHash: `sync-hash-${id.toString()}`,
    authzLevel: 'member' as const,
    corporationId,
    allianceId: null,
    status: 'active' as const,
  };
}

describe.skipIf(!run)('GET /api/v1/sync (Postgres)', () => {
  let mapId = 0n;
  let header = '';

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapApiToken);
    await db.delete(apMap);
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));
    await db.delete(apUser);

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({
        target: apInstance.id,
        set: { accessMode: 'restricted', userApiEnabled: true },
      });
    await db
      .insert(apInstanceOwner)
      .values({ principalKind: 'corporation', principalId: CORP })
      .onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Sync Test Corp' }).onConflictDoNothing();

    const [u] = await db.insert(apUser).values({}).returning();
    userId = u!.id;
    await db.insert(apCharacter).values(mkChar(MAIN, CORP));
    await db
      .update(apUser)
      .set({ mainCharacterId: MAIN })
      .where(eq(apUser.id, userId));
    const [m] = await db
      .insert(apMap)
      .values({
        name: 'Sync Map',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['map'],
      })
      .returning();
    mapId = m!.id;

    const { token, hash, prefix } = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: hash,
      tokenPrefix: prefix,
      label: 'sync',
      scopes: ['map'],
    });
    header = `Bearer ${token}`;
    clearUserApiAuthCache();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('returns defaults when api_sync is null and honours ETag', async () => {
    const res = await syncGet!(
      new NextRequest('http://localhost/api/v1/sync', { headers: { Authorization: header } }),
      {},
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.sync.map).toEqual({ intervalSec: 30 });
    expect(body.data.bounds).toBeDefined();
    const etag = res.headers.get('etag');
    expect(etag).toBeTruthy();
    const res304 = await syncGet!(
      new NextRequest('http://localhost/api/v1/sync', {
        headers: { Authorization: header, 'If-None-Match': etag! },
      }),
      {},
    );
    expect(res304.status).toBe(304);
  });

  it('clamps out-of-range overrides on read', async () => {
    await db.update(apMap).set({ apiSync: { pilots: { intervalSec: 5 } } }).where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    const res = await syncGet!(
      new NextRequest('http://localhost/api/v1/sync', { headers: { Authorization: header } }),
      {},
    );
    const body = await res.json();
    expect(body.data.sync.pilots.intervalSec).toBe(10);
  });
});