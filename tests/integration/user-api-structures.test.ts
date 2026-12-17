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
  apMapSystem,
  apStructure,
  apStructureEvent,
  apUser,
  universeCategory,
  universeConstellation,
  universeGroup,
  universeRegion,
  universeSystem,
  universeType,
} from '@/db/schema';
import { GET as listGET, POST as createPOST } from '@/app/api/v1/structures/route';
import {
  DELETE as deletePOST,
  PATCH as patchPOST,
} from '@/app/api/v1/structures/[structureId]/route';
import {
  clearUserApiAuthCache,
  invalidateUserApiMap,
} from '@/lib/userApi/authorize';
import { __resetUserApiRateLimit } from '@/lib/userApi/rateLimit';
import { generateUserApiToken } from '@/lib/userApi/token';
import { __resetUserApiUsage } from '@/lib/userApi/usage';

const run = process.env.RUN_DB_TESTS === '1';
const CORP_A = 97349501n;
const CORP_B = 97349502n;
const MAIN = 97349511n;
const REGION = 97349520;
const CONST = 97349521;
const SYSTEM_ID = 97349504;
const CATEGORY = 97349505;
const GROUP = 97349506;
const TYPE_ID = 97349507;
const MAP_A = 'Structures API Map A';
const emptyCtx = { params: Promise.resolve({}) };

describe.skipIf(!run)('user API structures', () => {
  let mapAId = 0n;
  let foreignStructId = 0n;
  let readToken = '';
  let writeToken = '';
  let userId = 0;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apStructureEvent);
    await db.delete(apStructure);
    await db.delete(apMapApiToken);
    await db.delete(apMapSystem);
    await db.delete(apMap).where(eq(apMap.name, MAP_A));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP_A }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP_A, name: 'Struct API Corp A' }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP_B, name: 'Struct API Corp B' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Struct API Main',
      ownerHash: 'struct-api-hash',
      authzLevel: 'member',
      corporationId: CORP_A,
      status: 'active',
    });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));

    await db.insert(universeRegion).values({ id: REGION, name: 'Struct Region' }).onConflictDoNothing();
    await db
      .insert(universeConstellation)
      .values({ id: CONST, regionId: REGION, name: 'Struct Const' })
      .onConflictDoNothing();
    await db
      .insert(universeSystem)
      .values({ id: SYSTEM_ID, constellationId: CONST, name: 'J-STRUCT', security: 'C4' })
      .onConflictDoNothing();
    await db.insert(universeCategory).values({ id: CATEGORY, name: 'Struct Cat' }).onConflictDoNothing();
    await db
      .insert(universeGroup)
      .values({ id: GROUP, categoryId: CATEGORY, name: 'Struct Grp' })
      .onConflictDoNothing();
    await db
      .insert(universeType)
      .values({ id: TYPE_ID, groupId: GROUP, name: 'Struct Type' })
      .onConflictDoNothing();

    const [map] = await db
      .insert(apMap)
      .values({
        name: MAP_A,
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP_A,
        apiEnabled: true,
        apiScopes: ['structures', 'structures_write'],
      })
      .returning({ id: apMap.id });
    mapAId = map!.id;
    await db.insert(apMapSystem).values({ mapId: mapAId, systemId: SYSTEM_ID, visible: true });

    const [foreign] = await db
      .insert(apStructure)
      .values({
        systemId: SYSTEM_ID,
        name: 'Foreign Keep',
        structureTypeId: TYPE_ID,
        scope: 'corp',
        scopeCorporationId: CORP_B,
      })
      .returning({ id: apStructure.id });
    foreignStructId = foreign!.id;

    const readMint = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId: mapAId,
      userId,
      tokenHash: readMint.hash,
      tokenPrefix: readMint.prefix,
      label: 'struct read',
      scopes: ['structures'],
    });
    readToken = readMint.token;

    const writeMint = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId: mapAId,
      userId,
      tokenHash: writeMint.hash,
      tokenPrefix: writeMint.prefix,
      label: 'struct write',
      scopes: ['structures_write'],
      client: 'eves-little-copilot',
    });
    writeToken = writeMint.token;
  });

  beforeEach(() => {
    __resetUserApiRateLimit();
    __resetUserApiUsage();
    clearUserApiAuthCache();
    invalidateUserApiMap(mapAId);
  });

  afterAll(async () => {
    await pool.end();
  });

  function auth(token: string) {
    return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  }

  it('refuses GET without structures scope intersection', async () => {
    const ro = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId: mapAId,
      userId,
      tokenHash: ro.hash,
      tokenPrefix: ro.prefix,
      label: 'map only',
      scopes: ['map'],
    });
    const res = await listGET!(
      new NextRequest(`http://localhost/api/v1/structures?systemId=${SYSTEM_ID}`, {
        headers: { authorization: `Bearer ${ro.token}` },
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('insufficient_scope');
  });

  it('lists structures for a system on the token map', async () => {
    const res = await listGET!(
      new NextRequest(`http://localhost/api/v1/structures?systemId=${SYSTEM_ID}`, {
        headers: { authorization: `Bearer ${readToken}` },
      }),
      emptyCtx,
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);
  });

  it('creates, updates, deletes under map tenancy and records viaClient on audit rows', async () => {
    const createRes = await createPOST!(
      new NextRequest('http://localhost/api/v1/structures', {
        method: 'POST',
        headers: auth(writeToken),
        body: JSON.stringify({
          systemId: SYSTEM_ID,
          name: 'Fortizar',
          structureTypeId: TYPE_ID,
        }),
      }),
      emptyCtx,
    );
    expect(createRes.status).toBe(200);
    const structureId = (await createRes.json()).data.id as string;

    const [ev] = await db
      .select({ payload: apStructureEvent.payload })
      .from(apStructureEvent)
      .where(and(eq(apStructureEvent.structureId, BigInt(structureId)), eq(apStructureEvent.kind, 'create')))
      .orderBy(apStructureEvent.id)
      .limit(1);
    expect((ev?.payload as { viaClient?: string }).viaClient).toBe('eves-little-copilot');

    const patchRes = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/structures/${structureId}`, {
        method: 'PATCH',
        headers: auth(writeToken),
        body: JSON.stringify({ name: 'Renamed' }),
      }),
      { params: Promise.resolve({ structureId }) },
    );
    expect(patchRes.status).toBe(200);

    const delRes = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/structures/${structureId}`, {
        method: 'DELETE',
        headers: auth(writeToken),
      }),
      { params: Promise.resolve({ structureId }) },
    );
    expect(delRes.status).toBe(200);
  });

  it('returns not_found for a structure another tenant owns', async () => {
    const res = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/structures/${foreignStructId}`, {
        method: 'PATCH',
        headers: auth(writeToken),
        body: JSON.stringify({ name: 'Stolen' }),
      }),
      { params: Promise.resolve({ structureId: foreignStructId.toString() }) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('not_found');
  });

  it('returns not_found when the system is not on the token map', async () => {
    const offMap = 97349599;
    await db
      .insert(universeSystem)
      .values({ id: offMap, constellationId: CONST, name: 'J-OFF', security: 'C4' })
      .onConflictDoNothing();
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/structures', {
        method: 'POST',
        headers: auth(writeToken),
        body: JSON.stringify({
          systemId: offMap,
          name: 'Off map',
          structureTypeId: TYPE_ID,
        }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('not_found');
  });
});