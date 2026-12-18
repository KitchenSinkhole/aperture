// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apCorporation,
  apInstance,
  apInstanceOwner,
  apMap,
  apMapApiToken,
  apUser,
  apUserApiDevice,
} from '@/db/schema';
import { POST as startPOST } from '@/app/api/v1/device/start/route';
import { POST as tokenPOST } from '@/app/api/v1/device/token/route';
import {
  __resetUserApiDeviceRateLimit,
  decideDeviceAuthorization,
  normalizeUserCode,
} from '@/lib/userApi/device';
import { invalidateUserApiInstanceSwitch } from '@/lib/userApi/instance';
import { apertureConfig } from '../../aperture.config';

const run = process.env.RUN_DB_TESTS === '1';
const POLL_MS = apertureConfig.USER_API_DEVICE_POLL_INTERVAL_SEC * 1000;
const CORP = 97349401n;
const MAIN = 97349411n;

describe.skipIf(!run)('Device authorization multi-map', () => {
  let userId = 0;
  let mapA = 0n;
  let mapB = 0n;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apUserApiDevice);
    await db.delete(apMapApiToken);
    for (const name of ['Multi A', 'Multi B']) {
      const rows = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, name));
      for (const r of rows) await db.delete(apMap).where(eq(apMap.id, r.id));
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
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db
      .insert(apCorporation)
      .values({ id: CORP, name: 'Multi Corp' })
      .onConflictDoUpdate({ target: apCorporation.id, set: { name: 'Multi Corp' } });
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Multi Main',
      ownerHash: 'multi-hash',
      authzLevel: 'member',
      corporationId: CORP,
      allianceId: null,
      status: 'active',
    }).onConflictDoUpdate({ target: apCharacter.id, set: { userId, corporationId: CORP, status: 'active' } });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    const [a] = await db
      .insert(apMap)
      .values({
        name: 'Multi A',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['signatures', 'signatures_write'],
      })
      .returning({ id: apMap.id });
    const [b] = await db
      .insert(apMap)
      .values({
        name: 'Multi B',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['signatures', 'signatures_write'],
      })
      .returning({ id: apMap.id });
    mapA = a!.id;
    mapB = b!.id;
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    __resetUserApiDeviceRateLimit();
    invalidateUserApiInstanceSwitch();
    await db.delete(apUserApiDevice);
    await db.delete(apMapApiToken);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await pool.end();
  });

  async function startMulti() {
    const res = await startPOST(
      new NextRequest('http://localhost/api/v1/device/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.20' },
        body: JSON.stringify({
          client: 'eves-little-copilot',
          scopes: ['signatures', 'signatures_write'],
          multipleMaps: true,
        }),
      }),
      { params: Promise.resolve({}) },
    );
    const body = await res.json();
    return body.data as { deviceCode: string; userCode: string };
  }

  it('mints N tokens in one approval and delivers a bundle once', async () => {
    const { deviceCode, userCode } = await startMulti();
    const approved = await decideDeviceAuthorization(
      { userCode, mapIds: [mapA.toString(), mapB.toString()], approve: true },
      userId,
      MAIN,
    );
    expect(approved.ok).toBe(true);
    if (approved.ok) {
      expect(approved.linkedMapCount).toBe(2);
    }

    const tokens = await db.select().from(apMapApiToken);
    expect(tokens).toHaveLength(2);

    vi.advanceTimersByTime(POLL_MS + 1);
    const poll = await tokenPOST(
      new NextRequest('http://localhost/api/v1/device/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deviceCode }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(poll.status).toBe(200);
    const payload = await poll.json();
    expect(payload.data.tokens).toHaveLength(2);
    expect(payload.data.token).toBeUndefined();
  });

  it('rolls back when any map is at cap and leaves the session pending', async () => {
    for (let i = 0; i < apertureConfig.USER_API_MAX_TOKENS_PER_ACCOUNT_PER_MAP; i++) {
      const { userCode } = await startMulti();
      await decideDeviceAuthorization({ userCode, mapIds: [mapA.toString()], approve: true }, userId, MAIN);
      await db.delete(apUserApiDevice);
    }
    const { userCode } = await startMulti();
    const res = await decideDeviceAuthorization(
      { userCode, mapIds: [mapA.toString(), mapB.toString()], approve: true },
      userId,
      MAIN,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.rollback?.mapName).toBe('Multi A');

    const onB = await db
      .select()
      .from(apMapApiToken)
      .where(eq(apMapApiToken.mapId, mapB));
    expect(onB).toHaveLength(0);

    const [session] = await db
      .select({ status: apUserApiDevice.status })
      .from(apUserApiDevice)
      .where(eq(apUserApiDevice.userCode, normalizeUserCode(userCode)));
    expect(session?.status).toBe('pending');
  });
});