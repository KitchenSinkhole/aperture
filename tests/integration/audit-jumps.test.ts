// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, inArray } from 'drizzle-orm';
import type { JobHelpers } from 'graphile-worker';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapConnection,
  apMapConnectionLog,
  apMapEvent,
  apMapSystem,
  apUser,
  universeCategory,
  universeConstellation,
  universeGroup,
  universeRegion,
  universeSystem,
  universeType,
} from '@/db/schema';
import { env } from '@/lib/env';
import { eolExpiry } from '@/lib/jobs/tasks/eolExpiry';
import { expiredConnections } from '@/lib/jobs/tasks/expiredConnections';
import { deleteConnection } from '@/lib/map/mutations/connections';
import { addSystem } from '@/lib/map/mutations/systems';
import type { AuditExtras } from '@/types';

/**
 * The jumps a `connection.delete` event keeps in `audit.jumps`, through each of the
 * three sites that delete a connection.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-jumps
 */
const run = process.env.RUN_DB_TESTS === '1';
const FAKE_HELPERS = {} as unknown as JobHelpers;

const REGION = 98100001;
const CONSTELLATION = 98100001;
const SYSTEM_A = 98100002;
const SYSTEM_B = 98100003;
const CATEGORY = 98100001;
const GROUP = 98100001;
const SHIP = 98100010;
const PILOT = 98100020n;
const MAP_NAME = 'Audit Jumps Test Map';

const HOUR = 3_600_000;
const FIRST_JUMP = new Date('2026-06-01T12:00:00.000Z');
const SECOND_JUMP = new Date('2026-06-01T12:05:00.000Z');

let mapId = 0n;
let systemA = 0n;
let systemB = 0n;

async function connect(fields: Partial<typeof apMapConnection.$inferInsert> = {}): Promise<bigint> {
  const [row] = await db
    .insert(apMapConnection)
    .values({
      mapId,
      sourceMapSystemId: systemA,
      targetMapSystemId: systemB,
      scope: 'wh',
      ...fields,
    })
    .returning({ id: apMapConnection.id });
  return row!.id;
}

/** An unattributed first jump, then one by a known pilot in a known ship. */
async function logTwoJumps(connectionId: bigint) {
  await db.insert(apMapConnectionLog).values([
    { connectionId, mass: 1_000_000n, jumpedAt: FIRST_JUMP },
    {
      connectionId,
      characterId: PILOT,
      shipTypeId: SHIP,
      mass: 1_350_000_000n,
      jumpedAt: SECOND_JUMP,
    },
  ]);
}

const TWO_JUMPS = [
  { c: PILOT.toString(), s: SHIP, m: 1_350_000_000, t: SECOND_JUMP.toISOString() },
  { c: null, s: null, m: 1_000_000, t: FIRST_JUMP.toISOString() },
];

/** The stored `connection.delete` event of one connection. */
async function deleteEvent(connectionId: bigint) {
  const rows = await db
    .select({ payload: apMapEvent.payload, audit: apMapEvent.audit })
    .from(apMapEvent)
    .where(
      and(
        eq(apMapEvent.mapId, mapId),
        eq(apMapEvent.kind, 'connection.delete'),
        eq(apMapEvent.subjectId, connectionId),
      ),
    );
  expect(rows).toHaveLength(1);
  return {
    payload: rows[0]!.payload as Record<string, unknown>,
    audit: rows[0]!.audit as AuditExtras | null,
  };
}

async function removeByHand(connectionId: bigint) {
  const result = await deleteConnection({
    mapId,
    connectionId,
    characterId: null,
    cause: 'manual_removed',
  });
  if (!result.ok) throw new Error(result.error);
}

describe.skipIf(!run)('audit.jumps on connection.delete (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    const [user] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    await db
      .insert(apCharacter)
      .values({
        id: PILOT,
        userId: user!.id,
        name: 'Audit Jumps Pilot',
        ownerHash: `hash-${PILOT}`,
      });

    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Jumps Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Jumps Const' });
    await db.insert(universeSystem).values([
      { id: SYSTEM_A, constellationId: CONSTELLATION, name: 'J181002', security: 'C4' },
      { id: SYSTEM_B, constellationId: CONSTELLATION, name: 'J181003', security: 'C4' },
    ]);
    await db.insert(universeCategory).values({ id: CATEGORY, name: 'Audit Jumps Cat' });
    await db
      .insert(universeGroup)
      .values({ id: GROUP, categoryId: CATEGORY, name: 'Audit Jumps Grp' });
    await db.insert(universeType).values({ id: SHIP, groupId: GROUP, name: 'Audit Jumps Ship' });

    const [m] = await db
      .insert(apMap)
      .values({
        name: MAP_NAME,
        scope: 'all',
        type: 'private',
        deleteEolConnections: true,
        deleteExpiredConnections: true,
      })
      .returning({ id: apMap.id });
    mapId = m!.id;
    const place = async (systemId: number) => {
      const result = await addSystem({ mapId, systemId, characterId: null });
      if (!result.ok || !('id' in result.data)) throw new Error('system not placed');
      return BigInt(result.data.id);
    };
    systemA = await place(SYSTEM_A);
    systemB = await place(SYSTEM_B);
  });

  afterEach(async () => {
    if (mapId) await db.delete(apMapConnection).where(eq(apMapConnection.mapId, mapId));
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('keeps the jumps of a connection deleted by a user', async () => {
    const id = await connect();
    await logTwoJumps(id);
    await removeByHand(id);
    expect((await deleteEvent(id)).audit).toEqual({ jumps: TWO_JUMPS });
  });

  it('keeps the jumps of a connection reaped by the EOL cron', async () => {
    const id = await connect({
      eolStage: 'eol',
      eolSource: 'observed',
      eolAt: new Date(Date.now() - 5 * HOUR),
    });
    await logTwoJumps(id);
    await eolExpiry.run(null, FAKE_HELPERS);
    const event = await deleteEvent(id);
    expect(event.payload.cause).toBe('eol_reaped');
    expect(event.audit).toEqual({ jumps: TWO_JUMPS });
  });

  it('keeps the jumps of a connection swept by the 48h cron', async () => {
    const id = await connect({ createdAt: new Date(Date.now() - 49 * HOUR) });
    await logTwoJumps(id);
    await expiredConnections.run(null, FAKE_HELPERS);
    const event = await deleteEvent(id);
    expect(event.payload.cause).toBe('expired_swept');
    expect(event.audit).toEqual({ jumps: TWO_JUMPS });
  });

  it('keeps only the jumps of the deleted connection, and an empty list when it had none', async () => {
    const jumped = await connect();
    const unused = await connect();
    await logTwoJumps(jumped);
    await removeByHand(unused);
    expect((await deleteEvent(unused)).audit).toEqual({ jumps: [] });
  });

  it('caps the list at the newest 500 jumps', async () => {
    const id = await connect();
    // Mass n is logged n seconds in, so the oldest jump is the one of mass 1.
    await db.insert(apMapConnectionLog).values(
      Array.from({ length: 501 }, (_, i) => ({
        connectionId: id,
        mass: BigInt(i + 1),
        jumpedAt: new Date(FIRST_JUMP.getTime() + (i + 1) * 1000),
      })),
    );
    await removeByHand(id);
    const jumps = (await deleteEvent(id)).audit!.jumps!;
    expect(jumps.map((jump) => jump.m)).toEqual(Array.from({ length: 500 }, (_, i) => 501 - i));
  });

  it('broadcasts no jumps', async () => {
    const id = await connect();
    await logTwoJumps(id);
    const listener = new Client({ connectionString: env.DATABASE_URL });
    await listener.connect();
    try {
      const received = new Promise<string>((resolve) => {
        listener.on('notification', (msg) => resolve(msg.payload ?? ''));
      });
      await listener.query(`LISTEN "map:${mapId}"`);
      await removeByHand(id);
      const message: unknown = JSON.parse(await received);
      expect(message).toEqual({
        kind: 'connection.delete',
        eventId: expect.any(Number),
        id: id.toString(),
        source: systemA.toString(),
        target: systemB.toString(),
        cause: 'manual_removed',
        bornAt: expect.any(String),
        lastAliveAt: expect.any(String),
        scope: 'wh',
        massStatus: 'fresh',
        isRolling: false,
        isStatic: false,
        eolStage: 'none',
        eolAt: null,
        eolSource: null,
        wasDormant: false,
        wormholeCode: null,
      });
      expect((await deleteEvent(id)).payload).toEqual(message);
    } finally {
      await listener.end();
    }
  });
});

async function cleanup() {
  const maps = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, MAP_NAME));
  const mapIds = maps.map((m) => m.id);
  if (mapIds.length > 0) {
    await db.delete(apMapEvent).where(inArray(apMapEvent.mapId, mapIds));
    // Cascades to connections and their jumps.
    await db.delete(apMapSystem).where(inArray(apMapSystem.mapId, mapIds));
    await db.delete(apMap).where(inArray(apMap.id, mapIds));
  }
  const [pilot] = await db
    .select({ userId: apCharacter.userId })
    .from(apCharacter)
    .where(eq(apCharacter.id, PILOT));
  // Cascades to the character.
  if (pilot) await db.delete(apUser).where(eq(apUser.id, pilot.userId));
  await db.delete(universeType).where(eq(universeType.id, SHIP));
  await db.delete(universeGroup).where(eq(universeGroup.id, GROUP));
  await db.delete(universeCategory).where(eq(universeCategory.id, CATEGORY));
  await db.delete(universeSystem).where(inArray(universeSystem.id, [SYSTEM_A, SYSTEM_B]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
