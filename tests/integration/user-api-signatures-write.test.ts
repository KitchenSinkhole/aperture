// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apCorporation,
  apInstance,
  apInstanceOwner,
  apMap,
  apMapApiToken,
  apMapEvent,
  apMapSignature,
  apMapSystem,
  apUser,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { POST as createPOST } from '@/app/api/v1/signatures/route';
import { PATCH as patchPOST, DELETE as deletePOST } from '@/app/api/v1/signatures/[signatureId]/route';
import {
  clearUserApiAuthCache,
  invalidateUserApiMap,
} from '@/lib/userApi/authorize';
import { __resetUserApiRateLimit } from '@/lib/userApi/rateLimit';
import { generateUserApiToken } from '@/lib/userApi/token';
import { __resetUserApiUsage } from '@/lib/userApi/usage';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97349201n;
const MAIN = 97349211n;
const REGION = 97349202;
const CONST = 97349203;
const SYSTEM_ID = 97349204;
const emptyCtx = { params: Promise.resolve({}) };

describe.skipIf(!run)('user API signature writes', () => {
  let mapId = 0n;
  let mapSystemId = 0n;
  let token = '';
  let userId = 0;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapEvent);
    await db.delete(apMapSignature);
    await db.delete(apMapApiToken);
    await db.delete(apMapSystem);
    await db.delete(apMap).where(eq(apMap.name, 'Sig Write API Map'));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));
    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Sig Write Corp' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Sig Write Main',
      ownerHash: 'sig-write-hash',
      authzLevel: 'member',
      corporationId: CORP,
      status: 'active',
    });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    await db.insert(universeRegion).values({ id: REGION, name: 'Sig Write Region' }).onConflictDoNothing();
    await db
      .insert(universeConstellation)
      .values({ id: CONST, regionId: REGION, name: 'Sig Write Const' })
      .onConflictDoNothing();
    await db
      .insert(universeSystem)
      .values({ id: SYSTEM_ID, constellationId: CONST, name: 'J-SIG-WRITE', security: 'C4' })
      .onConflictDoNothing();
    const [map] = await db
      .insert(apMap)
      .values({
        name: 'Sig Write API Map',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['signatures_write'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;
    const [ms] = await db
      .insert(apMapSystem)
      .values({ mapId, systemId: SYSTEM_ID, visible: true })
      .returning({ id: apMapSystem.id });
    mapSystemId = ms!.id;
    const minted = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: minted.hash,
      tokenPrefix: minted.prefix,
      label: 'sig write',
      scopes: ['signatures_write'],
      client: 'eves-little-copilot',
    });
    token = minted.token;
  });

  beforeEach(() => {
    __resetUserApiRateLimit();
    __resetUserApiUsage();
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function authHeaders(): Promise<HeadersInit> {
    return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  }

  it('returns api_disabled when the map API is off', async () => {
    await db.update(apMap).set({ apiEnabled: false }).where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/signatures', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          mapSystemId: mapSystemId.toString(),
          sigId: 'OFF',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('api_disabled');
    await db.update(apMap).set({ apiEnabled: true }).where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
  });

  it('returns insufficient_scope when the map does not expose signatures_write', async () => {
    await db.update(apMap).set({ apiScopes: ['signatures'] }).where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/signatures', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          mapSystemId: mapSystemId.toString(),
          sigId: 'MAP',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('insufficient_scope');
    await db
      .update(apMap)
      .set({ apiScopes: ['signatures_write'] })
      .where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
  });

  it('refuses without write scope intersection', async () => {
    const readOnly = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: readOnly.hash,
      tokenPrefix: readOnly.prefix,
      label: 'read only',
      scopes: ['signatures'],
    });
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/signatures', {
        method: 'POST',
        headers: { authorization: `Bearer ${readOnly.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          mapSystemId: mapSystemId.toString(),
          sigId: 'ABC',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.code).toBe('insufficient_scope');
  });

  it('creates a signature and records via.client on the map event', async () => {
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/signatures', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({
          mapSystemId: mapSystemId.toString(),
          sigId: 'WR1',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    const sigId = json.data.id as string;
    const [event] = await db
      .select({ payload: apMapEvent.payload })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.kind, 'signature.create')))
      .orderBy(apMapEvent.id)
      .limit(1);
    expect((event?.payload as { via?: { client: string } }).via?.client).toBe('eves-little-copilot');

    const badMapSystem = mapSystemId + 999n;
    const patchRes = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/signatures/${sigId}`, {
        method: 'PATCH',
        headers: await authHeaders(),
        body: JSON.stringify({ sigId: 'WR2' }),
      }),
      { params: Promise.resolve({ signatureId: sigId }) },
    );
    expect(patchRes.status).toBe(200);

    const delRes = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/signatures/${sigId}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      }),
      { params: Promise.resolve({ signatureId: sigId }) },
    );
    expect(delRes.status).toBe(200);

    const missing = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/signatures/${badMapSystem}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      }),
      { params: Promise.resolve({ signatureId: badMapSystem.toString() }) },
    );
    expect(missing.status).toBe(404);
    expect((await missing.json()).code).toBe('not_found');
  });
});