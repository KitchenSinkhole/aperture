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
import { POST as rotatePost } from '@/app/api/v1/token/rotate/route';
import { apertureConfig } from '../../aperture.config';
import { generateUserApiToken } from '@/lib/userApi/token';
import type { ApiScope } from '@/types';
import { authorizeUserApiBearer, clearUserApiAuthCache } from '@/lib/userApi/authorize';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97439001n;
const MAIN = 97430001n;

let userId = 0;

function mkChar(id: bigint, corporationId: bigint) {
  return {
    id,
    userId,
    name: `Rotate ${id.toString()}`,
    ownerHash: `rotate-hash-${id.toString()}`,
    authzLevel: 'member' as const,
    corporationId,
    allianceId: null,
    status: 'active' as const,
  };
}

describe.skipIf(!run)('POST /api/v1/token/rotate (Postgres)', () => {
  let appHeader = '';
  let manualHeader = '';

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapApiToken);
    await db.delete(apMap);
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));
    await db.delete(apUser);

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db
      .insert(apInstanceOwner)
      .values({ principalKind: 'corporation', principalId: CORP })
      .onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Rotate Corp' }).onConflictDoNothing();

    const [u] = await db.insert(apUser).values({}).returning();
    userId = u!.id;
    await db.insert(apCharacter).values(mkChar(MAIN, CORP));
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    const [m] = await db
      .insert(apMap)
      .values({
        name: 'Rotate Map',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['map'],
      })
      .returning();

    const app = generateUserApiToken();
    const manual = generateUserApiToken();
    await db.insert(apMapApiToken).values([
      {
        mapId: m!.id,
        userId,
        tokenHash: app.hash,
        tokenPrefix: app.prefix,
        label: 'app',
        scopes: ['map'],
        client: 'eve-little-copilot',
      },
      {
        mapId: m!.id,
        userId,
        tokenHash: manual.hash,
        tokenPrefix: manual.prefix,
        label: 'manual',
        scopes: ['map'],
        client: null,
      },
    ]);
    appHeader = `Bearer ${app.token}`;
    manualHeader = `Bearer ${manual.token}`;
    clearUserApiAuthCache();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('rejects manual tokens', async () => {
    const res = await rotatePost!(
      new NextRequest('http://localhost/api/v1/token/rotate', {
        method: 'POST',
        headers: { Authorization: manualHeader },
      }),
      {},
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe('invalid_request');
  });

  it('rotates an app token and revokes the old one immediately', async () => {
    const res = await rotatePost!(
      new NextRequest('http://localhost/api/v1/token/rotate', {
        method: 'POST',
        headers: { Authorization: appHeader },
      }),
      {},
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.token.startsWith('apu_')).toBe(true);
    clearUserApiAuthCache();
    const old = await authorizeUserApiBearer(appHeader);
    expect(old.ok).toBe(false);
    const next = await authorizeUserApiBearer(`Bearer ${body.data.token}`);
    expect(next.ok).toBe(true);
  });

  it('rotates at the per-map live-token cap', async () => {
    await db.delete(apMapApiToken);
    const [mapRow] = await db.select({ id: apMap.id }).from(apMap).limit(1);
    const mapScopes: ApiScope[] = ['map'];
    const clientId = 'eves-little-copilot';
    const fillerValues = Array.from(
      { length: apertureConfig.USER_API_MAX_TOKENS_PER_ACCOUNT_PER_MAP - 1 },
      (_, i) => {
        const t = generateUserApiToken();
        return {
          mapId: mapRow!.id,
          userId,
          tokenHash: t.hash,
          tokenPrefix: t.prefix,
          label: `filler-${i}`,
          scopes: mapScopes,
          client: clientId,
        };
      },
    );
    const rotateTarget = generateUserApiToken();
    await db.insert(apMapApiToken).values([
      ...fillerValues,
      {
        mapId: mapRow!.id,
        userId,
        tokenHash: rotateTarget.hash,
        tokenPrefix: rotateTarget.prefix,
        label: 'rotate-at-cap',
        scopes: mapScopes,
        client: clientId,
      },
    ]);
    clearUserApiAuthCache();
    const capHeader = `Bearer ${rotateTarget.token}`;
    const res = await rotatePost!(
      new NextRequest('http://localhost/api/v1/token/rotate', {
        method: 'POST',
        headers: { Authorization: capHeader },
      }),
      {},
    );
    expect(res.status).toBe(200);
    clearUserApiAuthCache();
    const old = await authorizeUserApiBearer(capHeader);
    expect(old.ok).toBe(false);
  });

  it('rate-limits a second rotate within an hour for the same client on the map', async () => {
    await db.delete(apMapApiToken);
    const [mapRow] = await db.select({ id: apMap.id }).from(apMap).limit(1);
    const fresh = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId: mapRow!.id,
      userId,
      tokenHash: fresh.hash,
      tokenPrefix: fresh.prefix,
      label: 'throttle',
      scopes: ['map'],
      client: 'eve-little-copilot',
    });
    clearUserApiAuthCache();
    const header = `Bearer ${fresh.token}`;
    const first = await rotatePost!(
      new NextRequest('http://localhost/api/v1/token/rotate', {
        method: 'POST',
        headers: { Authorization: header },
      }),
      {},
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.ok).toBe(true);
    clearUserApiAuthCache();
    const successorHeader = `Bearer ${firstBody.data.token as string}`;
    const second = await rotatePost!(
      new NextRequest('http://localhost/api/v1/token/rotate', {
        method: 'POST',
        headers: { Authorization: successorHeader },
      }),
      {},
    );
    expect(second.status).toBe(429);
    expect((await second.json()).code).toBe('rate_limited');
  });
});