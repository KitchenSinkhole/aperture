// @vitest-environment node
import { vi } from 'vitest';

vi.mock('@/lib/esi/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/esi/client')>();
  return { ...actual, esiCall: vi.fn() };
});

import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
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
  apUser,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { POST as waypointPOST } from '@/app/api/v1/character/waypoint/route';
import { esiCall, EsiTokenError } from '@/lib/esi/client';
import {
  clearUserApiAuthCache,
  invalidateUserApiMap,
} from '@/lib/userApi/authorize';
import { __resetUserApiRateLimit } from '@/lib/userApi/rateLimit';
import { generateUserApiToken } from '@/lib/userApi/token';
import { __resetUserApiUsage } from '@/lib/userApi/usage';

const run = process.env.RUN_DB_TESTS === '1';
const mockedEsiCall = vi.mocked(esiCall);

const CORP = 97349701n;
const MAIN = 97349711n;
const REGION = 97349720;
const CONST = 97349721;
const ON_MAP = 97349704;
const OFF_MAP = 97349705;
const MAP_NAME = 'Waypoint API Map';
const emptyCtx = { params: Promise.resolve({}) };

describe.skipIf(!run)('user API character waypoint', () => {
  let mapId = 0n;
  let baseToken = '';
  let userId = 0;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapApiToken);
    await db.delete(apMapSystem);
    await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Waypoint Corp' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Waypoint Main',
      ownerHash: 'waypoint-hash',
      authzLevel: 'member',
      corporationId: CORP,
      status: 'active',
    });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));

    await db.insert(universeRegion).values({ id: REGION, name: 'Wp Region' }).onConflictDoNothing();
    await db
      .insert(universeConstellation)
      .values({ id: CONST, regionId: REGION, name: 'Wp Const' })
      .onConflictDoNothing();
    for (const id of [ON_MAP, OFF_MAP]) {
      await db
        .insert(universeSystem)
        .values({ id, constellationId: CONST, name: `J-WP-${id}`, security: 'C4' })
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
        apiScopes: ['map'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;
    await db.insert(apMapSystem).values({ mapId, systemId: ON_MAP, visible: true });

    const minted = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: minted.hash,
      tokenPrefix: minted.prefix,
      label: 'base link',
      scopes: ['map'],
    });
    baseToken = minted.token;
  });

  beforeEach(() => {
    __resetUserApiRateLimit();
    __resetUserApiUsage();
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
    mockedEsiCall.mockReset();
  });

  afterAll(async () => {
    await pool.end();
  });

  function auth() {
    return { authorization: `Bearer ${baseToken}`, 'content-type': 'application/json' };
  }

  it('sets waypoint with only the base map scope on the token', async () => {
    mockedEsiCall.mockResolvedValueOnce(null);
    const res = await waypointPOST!(
      new NextRequest('http://localhost/api/v1/character/waypoint', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ destinationId: ON_MAP }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(200);
    expect(mockedEsiCall).toHaveBeenCalledOnce();
    const call = mockedEsiCall.mock.calls[0]!;
    expect(call[0]).toBe('setWaypoint');
    expect(call[1].characterId).toBe(MAIN);
  });

  it('rejects a destination that is not on the token map', async () => {
    const res = await waypointPOST!(
      new NextRequest('http://localhost/api/v1/character/waypoint', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ destinationId: OFF_MAP }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('system_not_on_map');
    expect(mockedEsiCall).not.toHaveBeenCalled();
  });

  it('maps missing esi-ui.write_waypoint.v1 to esi_scope_missing', async () => {
    mockedEsiCall.mockRejectedValueOnce(
      new EsiTokenError(MAIN, new Error('missing esi-ui.write_waypoint.v1')),
    );
    const res = await waypointPOST!(
      new NextRequest('http://localhost/api/v1/character/waypoint', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ destinationId: ON_MAP }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('esi_scope_missing');
  });
});