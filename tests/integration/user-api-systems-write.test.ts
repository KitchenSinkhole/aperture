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
  apMapSystem,
  apUser,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { POST as createPOST } from '@/app/api/v1/systems/route';
import {
  DELETE as deletePOST,
  PATCH as patchPOST,
} from '@/app/api/v1/systems/[systemId]/route';
import {
  clearUserApiAuthCache,
  invalidateUserApiMap,
} from '@/lib/userApi/authorize';
import { __resetUserApiRateLimit } from '@/lib/userApi/rateLimit';
import { generateUserApiToken } from '@/lib/userApi/token';
import { __resetUserApiUsage } from '@/lib/userApi/usage';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97349401n;
const CORP_OTHER = 97349402n;
const MAIN = 97349411n;
const REGION = 97349420;
const CONST = 97349421;
const ON_MAP = 97349404;
const ADD_SYS = 97349405;
const MAP_NAME = 'Sys Write API Map';
const emptyCtx = { params: Promise.resolve({}) };

describe.skipIf(!run)('user API system writes', () => {
  let mapId = 0n;
  let otherMapSystemId = 0n;
  let token = '';
  let userId = 0;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapEvent);
    await db.delete(apMapApiToken);
    await db.delete(apMapSystem);
    await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Sys Write Corp' }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP_OTHER, name: 'Sys Other Corp' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Sys Write Main',
      ownerHash: 'sys-write-hash',
      authzLevel: 'member',
      corporationId: CORP,
      status: 'active',
    });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    await db.insert(universeRegion).values({ id: REGION, name: 'Sys Region' }).onConflictDoNothing();
    await db
      .insert(universeConstellation)
      .values({ id: CONST, regionId: REGION, name: 'Sys Const' })
      .onConflictDoNothing();
    for (const id of [ON_MAP, ADD_SYS]) {
      await db
        .insert(universeSystem)
        .values({ id, constellationId: CONST, name: `J-SYS-${id}`, security: '0.0' })
        .onConflictDoNothing();
    }

    const [map] = await db
      .insert(apMap)
      .values({
        name: MAP_NAME,
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['systems_write'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;
    await db.insert(apMapSystem).values({ mapId, systemId: ON_MAP, visible: true });

    const [otherMap] = await db
      .insert(apMap)
      .values({
        name: 'Sys Write Foreign',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP_OTHER,
        apiEnabled: true,
        apiScopes: ['systems_write'],
      })
      .returning({ id: apMap.id });
    const [oms] = await db
      .insert(apMapSystem)
      .values({ mapId: otherMap!.id, systemId: ON_MAP, visible: true })
      .returning({ id: apMapSystem.id });
    otherMapSystemId = oms!.id;

    const minted = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: minted.hash,
      tokenPrefix: minted.prefix,
      label: 'sys write',
      scopes: ['systems_write'],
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

  function auth() {
    return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  }

  it('refuses without systems_write on the token', async () => {
    const ro = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: ro.hash,
      tokenPrefix: ro.prefix,
      label: 'ro',
      scopes: ['map'],
    });
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/systems', {
        method: 'POST',
        headers: { authorization: `Bearer ${ro.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ systemId: ADD_SYS }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('insufficient_scope');
  });

  it('adds by EVE systemId, edits fields, removes, and records via.client', async () => {
    const addRes = await createPOST!(
      new NextRequest('http://localhost/api/v1/systems', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ systemId: ADD_SYS, positionX: 10, positionY: 20 }),
      }),
      emptyCtx,
    );
    expect(addRes.status).toBe(200);
    const mapSystemId = (await addRes.json()).data.id as string;

    const [ev] = await db
      .select({ payload: apMapEvent.payload })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.kind, 'system.added')))
      .orderBy(apMapEvent.id)
      .limit(1);
    expect((ev?.payload as { via?: { client: string } }).via?.client).toBe('eves-little-copilot');

    const patchRes = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/systems/${mapSystemId}`, {
        method: 'PATCH',
        headers: auth(),
        body: JSON.stringify({
          alias: 'API',
          tag: 'T1',
          status: 'friendly',
          locked: true,
          positionX: 15,
        }),
      }),
      { params: Promise.resolve({ systemId: mapSystemId }) },
    );
    expect(patchRes.status).toBe(200);

    const delLockedRes = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/systems/${mapSystemId}`, {
        method: 'DELETE',
        headers: auth(),
      }),
      { params: Promise.resolve({ systemId: mapSystemId }) },
    );
    expect(delLockedRes.status).toBe(400);
    expect((await delLockedRes.json()).code).toBe('invalid_request');

    const unlockRes = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/systems/${mapSystemId}`, {
        method: 'PATCH',
        headers: auth(),
        body: JSON.stringify({ locked: false }),
      }),
      { params: Promise.resolve({ systemId: mapSystemId }) },
    );
    expect(unlockRes.status).toBe(200);

    const delRes = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/systems/${mapSystemId}`, {
        method: 'DELETE',
        headers: auth(),
      }),
      { params: Promise.resolve({ systemId: mapSystemId }) },
    );
    expect(delRes.status).toBe(200);
  });

  it('returns not_found when patching a system on another map', async () => {
    const res = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/systems/${otherMapSystemId}`, {
        method: 'PATCH',
        headers: auth(),
        body: JSON.stringify({ alias: 'nope' }),
      }),
      { params: Promise.resolve({ systemId: otherMapSystemId.toString() }) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('not_found');
  });
});