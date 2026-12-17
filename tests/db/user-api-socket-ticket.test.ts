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
  apUserApiSocketTicket,
} from '@/db/schema';
import { POST as ticketPost } from '@/app/api/v1/socket/ticket/route';
import {
  consumeUserApiSocketTicket,
  mintUserApiSocketTicket,
} from '@/lib/userApi/socketTicket';
import { generateUserApiToken } from '@/lib/userApi/token';
import { clearUserApiAuthCache, resolveUserApiToken } from '@/lib/userApi/authorize';
import type { UserApiTokenRecord } from '@/types';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97429001n;
const MAIN = 97420001n;

let userId = 0;

function mkChar(id: bigint, corporationId: bigint) {
  return {
    id,
    userId,
    name: `Ticket ${id.toString()}`,
    ownerHash: `ticket-hash-${id.toString()}`,
    authzLevel: 'member' as const,
    corporationId,
    allianceId: null,
    status: 'active' as const,
  };
}

describe.skipIf(!run)('socket ticket (Postgres)', () => {
  let record: UserApiTokenRecord;
  let rawToken = '';

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apUserApiSocketTicket);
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
    await db.insert(apCorporation).values({ id: CORP, name: 'Ticket Corp' }).onConflictDoNothing();

    const [u] = await db.insert(apUser).values({}).returning();
    userId = u!.id;
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));
    await db.insert(apCharacter).values(mkChar(MAIN, CORP));
    const [m] = await db
      .insert(apMap)
      .values({
        name: 'Ticket Map',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['map'],
      })
      .returning();

    const { token, hash, prefix } = generateUserApiToken();
    rawToken = token;
    await db.insert(apMapApiToken).values({
      mapId: m!.id,
      userId,
      tokenHash: hash,
      tokenPrefix: prefix,
      label: 't',
      scopes: ['map'],
    });
    clearUserApiAuthCache();
    const loaded = await resolveUserApiToken(hash, Date.now());
    if (!loaded) throw new Error('token');
    record = loaded;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('mints and atomically consumes a ticket once', async () => {
    const minted = await mintUserApiSocketTicket(record);
    expect(minted.ok).toBe(true);
    if (!minted.ok) return;
    const ticket = (minted.data as { ticket: string }).ticket;
    const first = await consumeUserApiSocketTicket(ticket);
    expect(first?.tokenId).toBe(record.token.id);
    const second = await consumeUserApiSocketTicket(ticket);
    expect(second).toBeNull();
  });

  it('exposes POST /api/v1/socket/ticket', async () => {
    const res = await ticketPost!(
      new NextRequest('http://localhost/api/v1/socket/ticket', {
        method: 'POST',
        headers: { Authorization: `Bearer ${rawToken}` },
      }),
      {},
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.ticket.length).toBeGreaterThan(10);
  });
});