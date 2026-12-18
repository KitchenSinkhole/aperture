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
  apMapConnection,
  apMapEvent,
  apMapSystem,
  apUser,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { POST as createPOST } from '@/app/api/v1/connections/route';
import {
  DELETE as deletePOST,
  PATCH as patchPOST,
} from '@/app/api/v1/connections/[connectionId]/route';
import {
  clearUserApiAuthCache,
  invalidateUserApiMap,
} from '@/lib/userApi/authorize';
import { __resetUserApiRateLimit } from '@/lib/userApi/rateLimit';
import { generateUserApiToken } from '@/lib/userApi/token';
import { __resetUserApiUsage } from '@/lib/userApi/usage';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97349301n;
const CORP_OTHER = 97349302n;
const MAIN = 97349311n;
const REGION = 97349320;
const CONST = 97349321;
const SYS_ONE = 97349304;
const SYS_TWO = 97349305;
const MAP_NAME = 'Conn Write API Map';
const OTHER_MAP = 'Conn Write Other Map';
const emptyCtx = { params: Promise.resolve({}) };

describe.skipIf(!run)('user API connection writes', () => {
  let mapId = 0n;
  let otherMapId = 0n;
  let sysA = 0n;
  let sysB = 0n;
  let otherConnId = 0n;
  let token = '';
  let userId = 0;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapEvent);
    await db.delete(apMapConnection);
    await db.delete(apMapApiToken);
    await db.delete(apMapSystem);
    await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
    await db.delete(apMap).where(eq(apMap.name, OTHER_MAP));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Conn Write Corp' }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP_OTHER, name: 'Conn Other Corp' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Conn Write Main',
      ownerHash: 'conn-write-hash',
      authzLevel: 'member',
      corporationId: CORP,
      status: 'active',
    });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    await db.insert(universeRegion).values({ id: REGION, name: 'Conn Region' }).onConflictDoNothing();
    await db
      .insert(universeConstellation)
      .values({ id: CONST, regionId: REGION, name: 'Conn Const' })
      .onConflictDoNothing();
    for (const id of [SYS_ONE, SYS_TWO]) {
      await db
        .insert(universeSystem)
        .values({ id, constellationId: CONST, name: `J-CONN-${id}`, security: '0.0' })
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
        apiScopes: ['connections_write'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;
    const [msA] = await db
      .insert(apMapSystem)
      .values({ mapId, systemId: SYS_ONE, visible: true })
      .returning({ id: apMapSystem.id });
    const [msB] = await db
      .insert(apMapSystem)
      .values({ mapId, systemId: SYS_TWO, visible: true })
      .returning({ id: apMapSystem.id });
    sysA = msA!.id;
    sysB = msB!.id;

    const [otherMap] = await db
      .insert(apMap)
      .values({
        name: OTHER_MAP,
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP_OTHER,
        apiEnabled: true,
        apiScopes: ['connections_write'],
      })
      .returning({ id: apMap.id });
    otherMapId = otherMap!.id;
    const [oA] = await db
      .insert(apMapSystem)
      .values({ mapId: otherMapId, systemId: SYS_ONE, visible: true })
      .returning({ id: apMapSystem.id });
    const [oB] = await db
      .insert(apMapSystem)
      .values({ mapId: otherMapId, systemId: SYS_TWO, visible: true })
      .returning({ id: apMapSystem.id });
    const [oc] = await db
      .insert(apMapConnection)
      .values({
        mapId: otherMapId,
        sourceMapSystemId: oA!.id,
        targetMapSystemId: oB!.id,
        scope: 'wh',
        confirmedAt: new Date(),
      })
      .returning({ id: apMapConnection.id });
    otherConnId = oc!.id;

    const minted = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: minted.hash,
      tokenPrefix: minted.prefix,
      label: 'conn write',
      scopes: ['connections_write'],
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

  it('refuses without scope intersection on token and map', async () => {
    const readOnly = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: readOnly.hash,
      tokenPrefix: readOnly.prefix,
      label: 'map only',
      scopes: ['map'],
    });
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/connections', {
        method: 'POST',
        headers: { authorization: `Bearer ${readOnly.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ source: sysA.toString(), target: sysB.toString(), scope: 'wh' }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('insufficient_scope');
  });

  it('returns insufficient_scope when the map API is off', async () => {
    await db.update(apMap).set({ apiEnabled: false }).where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/connections', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ source: sysA.toString(), target: sysB.toString(), scope: 'wh' }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('api_disabled');
    await db.update(apMap).set({ apiEnabled: true }).where(eq(apMap.id, mapId));
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
  });

  it('creates, patches mass/EOL, deletes, and records via.client', async () => {
    const createRes = await createPOST!(
      new NextRequest('http://localhost/api/v1/connections', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ source: sysA.toString(), target: sysB.toString(), scope: 'wh' }),
      }),
      emptyCtx,
    );
    expect(createRes.status).toBe(200);
    const connId = (await createRes.json()).data.id as string;

    const [createdEvent] = await db
      .select({ payload: apMapEvent.payload })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.kind, 'connection.create')))
      .orderBy(apMapEvent.id)
      .limit(1);
    expect((createdEvent?.payload as { via?: { client: string } }).via?.client).toBe(
      'eves-little-copilot',
    );

    const patchRes = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/connections/${connId}`, {
        method: 'PATCH',
        headers: auth(),
        body: JSON.stringify({ massStatus: 'critical', eolStage: 'eol' }),
      }),
      { params: Promise.resolve({ connectionId: connId }) },
    );
    expect(patchRes.status).toBe(200);

    const delRes = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/connections/${connId}`, {
        method: 'DELETE',
        headers: auth(),
      }),
      { params: Promise.resolve({ connectionId: connId }) },
    );
    expect(delRes.status).toBe(200);
  });

  it('returns not_found for a connection on another map', async () => {
    const res = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/connections/${otherConnId}`, {
        method: 'DELETE',
        headers: auth(),
      }),
      { params: Promise.resolve({ connectionId: otherConnId.toString() }) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('not_found');
  });
});