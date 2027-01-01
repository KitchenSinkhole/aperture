// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { JobHelpers } from 'graphile-worker';
import { db, pool } from '@/db/client';
import {
  apJobRun,
  apMap,
  apMapConnection,
  apMapConnectionLog,
  apMapEvent,
  apMapSignature,
  apMapSystem,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { signatureReap } from '@/lib/jobs/tasks/signatureReap';
import { eolExpiry } from '@/lib/jobs/tasks/eolExpiry';
import { expiredConnections } from '@/lib/jobs/tasks/expiredConnections';
import { mapPurge } from '@/lib/jobs/tasks/mapPurge';

/**
 * Coverage:
 *  - "for each job, seed rows, invoke the handler directly, assert the
 *     expected rows go away **and** an `ap_map_event` row of the right kind
 *     is written for the row-level deletes."
 *  - "A LISTEN-side smoke confirms the `pg_notify` fires from the trigger as
 *     a result of the job-driven delete." — covered by the `ap_map_event`
 *     write because the AFTER INSERT trigger is the only thing that fires the
 *     notify; realtime-transport.test.ts already exercises the
 *     LISTEN side end-to-end.
 *
 * DB-gated like the rest:
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test
 */
const run = process.env.RUN_DB_TESTS === '1';
const FAKE_HELPERS = {} as unknown as JobHelpers;

const REGION = 98110001;
const CONSTELLATION = 98110001;
const SYS_A = 98110001;
const SYS_B = 98110002;

let activeMapId = 0n;
let optOutMapId = 0n;
let mapSystemA = 0n;
let mapSystemB = 0n;
let optOutSystemA = 0n;
let optOutSystemB = 0n;

describe.skipIf(!run)('Stage 11.2 housekeeping jobs (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    await db.insert(universeRegion).values({ id: REGION, name: 'Jobs Test Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Jobs Test Const' });
    await db.insert(universeSystem).values([
      { id: SYS_A, constellationId: CONSTELLATION, name: 'Jobs Test Sys A', security: 'C3' },
      { id: SYS_B, constellationId: CONSTELLATION, name: 'Jobs Test Sys B', security: 'H' },
    ]);

    // Map A: defaults — deleteEolConnections = true, deleteExpiredConnections = true.
    const [a] = await db
      .insert(apMap)
      .values({ scope: 'all', type: 'private', name: 'jobs-active-map' })
      .returning({ id: apMap.id });
    activeMapId = a!.id;

    // Map B: opts OUT of both EOL and 48h expiry — used to prove the guards work.
    const [b] = await db
      .insert(apMap)
      .values({
        scope: 'all',
        type: 'private',
        name: 'jobs-optout-map',
        deleteEolConnections: false,
        deleteExpiredConnections: false,
      })
      .returning({ id: apMap.id });
    optOutMapId = b!.id;

    const [sa] = await db
      .insert(apMapSystem)
      .values({ mapId: activeMapId, systemId: SYS_A, visible: true })
      .returning({ id: apMapSystem.id });
    mapSystemA = sa!.id;
    const [sb] = await db
      .insert(apMapSystem)
      .values({ mapId: activeMapId, systemId: SYS_B, visible: true })
      .returning({ id: apMapSystem.id });
    mapSystemB = sb!.id;

    const [oa] = await db
      .insert(apMapSystem)
      .values({ mapId: optOutMapId, systemId: SYS_A, visible: true })
      .returning({ id: apMapSystem.id });
    optOutSystemA = oa!.id;
    const [ob] = await db
      .insert(apMapSystem)
      .values({ mapId: optOutMapId, systemId: SYS_B, visible: true })
      .returning({ id: apMapSystem.id });
    optOutSystemB = ob!.id;
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  // ─── signature-reap ───────────────────────────────────────────────────────

  it('signatureReap deletes expired sigs and emits signature.delete events', async () => {
    // Two expired sigs on the active map, one not yet expired (control).
    const [expired1] = await db
      .insert(apMapSignature)
      .values({
        mapSystemId: mapSystemA,
        sigId: 'EXP',
        expiresAt: sql`now() - interval '1 hour'`,
      })
      .returning({ id: apMapSignature.id });
    const [expired2] = await db
      .insert(apMapSignature)
      .values({
        mapSystemId: mapSystemB,
        sigId: 'EXP',
        expiresAt: sql`now() - interval '5 minutes'`,
      })
      .returning({ id: apMapSignature.id });
    const [alive] = await db
      .insert(apMapSignature)
      .values({
        mapSystemId: mapSystemA,
        sigId: 'OK1',
        expiresAt: sql`now() + interval '1 day'`,
      })
      .returning({ id: apMapSignature.id });

    await signatureReap.run(null, FAKE_HELPERS);

    const gone = await db
      .select({ id: apMapSignature.id })
      .from(apMapSignature)
      .where(inArray(apMapSignature.id, [expired1!.id, expired2!.id, alive!.id]));
    expect(gone.map((r) => r.id)).toEqual([alive!.id]);

    const events = await db
      .select({ kind: apMapEvent.kind })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, activeMapId), eq(apMapEvent.kind, 'signature.delete')));
    expect(events.length).toBeGreaterThanOrEqual(2);

    const runRow = await lastJobRun('signature-reap');
    expect(runRow!.success).toBe(true);
    expect(runRow!.notes).toMatchObject({ deleted: 2, failed: 0 });
  });

  it('signatureReap skips soft-deleted maps', async () => {
    const [deletedMap] = await db
      .insert(apMap)
      .values({
        scope: 'all',
        type: 'private',
        name: 'jobs-deleted-map',
        deletedAt: sql`now() - interval '1 day'`,
      })
      .returning({ id: apMap.id });
    const [sysOnDeleted] = await db
      .insert(apMapSystem)
      .values({ mapId: deletedMap!.id, systemId: SYS_A, visible: true })
      .returning({ id: apMapSystem.id });
    const [sigOnDeleted] = await db
      .insert(apMapSignature)
      .values({
        mapSystemId: sysOnDeleted!.id,
        sigId: 'EXP',
        expiresAt: sql`now() - interval '1 hour'`,
      })
      .returning({ id: apMapSignature.id });

    await signatureReap.run(null, FAKE_HELPERS);

    const stillThere = await db
      .select({ id: apMapSignature.id })
      .from(apMapSignature)
      .where(eq(apMapSignature.id, sigOnDeleted!.id));
    expect(stillThere).toHaveLength(1);

    // Clean up the soft-deleted map so other tests aren't affected.
    await db.delete(apMap).where(eq(apMap.id, deletedMap!.id));
  });

  // ─── eol-expiry ────────────────────────────────────────────────────────────

  it('eolExpiry deletes EOL connections past their per-stage threshold on opted-in maps', async () => {
    // Active map, `eol` (5h) stage: stale (6h, dies) + fresh (4h45m, survives).
    const [staleEol] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'eol',
        eolSource: 'observed',
        eolAt: sql`now() - interval '6 hours'`,
        createdAt: sql`now() - interval '20 hours'`,
        isStatic: true,
      })
      .returning({
        id: apMapConnection.id,
        createdAt: apMapConnection.createdAt,
        eolAt: apMapConnection.eolAt,
        massStatus: apMapConnection.massStatus,
      });
    const [staleEolJump] = await db
      .insert(apMapConnectionLog)
      .values({
        connectionId: staleEol!.id,
        mass: 1_000_000n,
        jumpedAt: sql`now() - interval '2 hours'`,
      })
      .returning({ jumpedAt: apMapConnectionLog.jumpedAt });
    const [freshEol] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'eol',
        eolSource: 'observed',
        eolAt: sql`now() - interval '285 minutes'`,
      })
      .returning({ id: apMapConnection.id });
    // Active map, `critical` (2h) stage: stale (2h15m, dies) + fresh (1h45m,
    // survives) — proving the shorter critical threshold, since both would
    // survive under the 5h `eol` threshold.
    const [staleCritical] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'critical',
        eolSource: 'observed',
        eolAt: sql`now() - interval '135 minutes'`,
        // Mid-roll when reaped: the cron cause stands; roll state rides isRolling.
        isRolling: true,
      })
      .returning({ id: apMapConnection.id });
    const [freshCritical] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'critical',
        eolSource: 'observed',
        eolAt: sql`now() - interval '105 minutes'`,
      })
      .returning({ id: apMapConnection.id });
    // Active map, manual `expired` (1h) stage: stale (75m, dies) + fresh (45m,
    // survives) — proving the expired window is measured from eol_at too.
    const [staleExpired] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'expired',
        eolSource: 'observed',
        eolAt: sql`now() - interval '75 minutes'`,
      })
      .returning({ id: apMapConnection.id });
    const [freshExpired] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'expired',
        eolSource: 'observed',
        eolAt: sql`now() - interval '45 minutes'`,
      })
      .returning({ id: apMapConnection.id });
    // Active map, age-based estimate past the `eol` clock: never reaped, since
    // only an EOL a human set or confirmed counts.
    const [staleAuto] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        eolStage: 'eol',
        eolSource: 'auto',
        eolAt: sql`now() - interval '6 hours'`,
      })
      .returning({ id: apMapConnection.id });
    // Opt-out map: stale EOL that should survive because the map opted out.
    const [optOutStale] = await db
      .insert(apMapConnection)
      .values({
        mapId: optOutMapId,
        sourceMapSystemId: optOutSystemA,
        targetMapSystemId: optOutSystemB,
        scope: 'wh',
        eolStage: 'eol',
        eolSource: 'observed',
        eolAt: sql`now() - interval '6 hours'`,
      })
      .returning({ id: apMapConnection.id });

    await eolExpiry.run(null, FAKE_HELPERS);

    const ids = [
      staleEol!.id,
      freshEol!.id,
      staleCritical!.id,
      freshCritical!.id,
      staleExpired!.id,
      freshExpired!.id,
      staleAuto!.id,
      optOutStale!.id,
    ];
    const survivors = await db
      .select({ id: apMapConnection.id })
      .from(apMapConnection)
      .where(inArray(apMapConnection.id, ids));
    expect(new Set(survivors.map((r) => r.id))).toEqual(
      new Set([freshEol!.id, freshCritical!.id, freshExpired!.id, staleAuto!.id, optOutStale!.id]),
    );

    const events = await db
      .select({ kind: apMapEvent.kind })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, activeMapId), eq(apMapEvent.kind, 'connection.delete')));
    expect(events.length).toBeGreaterThanOrEqual(3);

    const eolPayload = await deletePayload(activeMapId, staleEol!.id);
    expect(eolPayload).toMatchObject({
      id: staleEol!.id.toString(),
      source: mapSystemA.toString(),
      target: mapSystemB.toString(),
      cause: 'eol_reaped',
      bornAt: staleEol!.createdAt.toISOString(),
      scope: 'wh',
      massStatus: staleEol!.massStatus,
      isRolling: false,
      isStatic: true,
      eolStage: 'eol',
      eolAt: staleEol!.eolAt!.toISOString(),
      wasDormant: false,
      wormholeCode: null,
    });
    expect(Date.parse(eolPayload.lastAliveAt as string)).toBeGreaterThanOrEqual(
      staleEolJump!.jumpedAt.getTime(),
    );
    expect(await deletePayload(activeMapId, staleCritical!.id)).toMatchObject({
      cause: 'eol_reaped',
      isRolling: true,
      eolStage: 'critical',
    });
    expect(await deletePayload(activeMapId, staleExpired!.id)).toMatchObject({
      cause: 'eol_reaped',
      eolStage: 'expired',
    });

    const runRow = await lastJobRun('eol-expiry');
    expect(runRow!.success).toBe(true);
    expect(runRow!.notes).toMatchObject({ deleted: 3, failed: 0 });

    // Clean up the survivors so the next test starts from a known state.
    await db
      .delete(apMapConnection)
      .where(
        inArray(apMapConnection.id, [
          freshEol!.id,
          freshCritical!.id,
          freshExpired!.id,
          staleAuto!.id,
          optOutStale!.id,
        ]),
      );
  });

  // ─── expired-connections ──────────────────────────────────────────────────

  it('expiredConnections deletes WH + abyssal connections older than 48h on opted-in maps', async () => {
    const [oldWh] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'wh',
        createdAt: sql`now() - interval '49 hours'`,
        // Dormant: an endpoint system was removed and the hole was never restored.
        confirmedAt: null,
      })
      .returning({
        id: apMapConnection.id,
        createdAt: apMapConnection.createdAt,
        updatedAt: apMapConnection.updatedAt,
        massStatus: apMapConnection.massStatus,
      });
    // A spent filament trace ages out the same way — nothing else ever removes
    // one, so without the reap a map that folds abyssal runs grows forever.
    const [oldAbyssal] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'abyssal',
        createdAt: sql`now() - interval '49 hours'`,
      })
      .returning({ id: apMapConnection.id });
    // Structural links never expire on age alone — the control.
    const [oldGate] = await db
      .insert(apMapConnection)
      .values({
        mapId: activeMapId,
        sourceMapSystemId: mapSystemA,
        targetMapSystemId: mapSystemB,
        scope: 'stargate',
        createdAt: sql`now() - interval '49 hours'`,
      })
      .returning({ id: apMapConnection.id });
    const [optOutOldWh] = await db
      .insert(apMapConnection)
      .values({
        mapId: optOutMapId,
        sourceMapSystemId: optOutSystemA,
        targetMapSystemId: optOutSystemB,
        scope: 'wh',
        createdAt: sql`now() - interval '49 hours'`,
      })
      .returning({ id: apMapConnection.id });

    await expiredConnections.run(null, FAKE_HELPERS);

    const survivors = await db
      .select({ id: apMapConnection.id })
      .from(apMapConnection)
      .where(
        inArray(apMapConnection.id, [oldWh!.id, oldAbyssal!.id, oldGate!.id, optOutOldWh!.id]),
      );
    expect(new Set(survivors.map((r) => r.id))).toEqual(new Set([oldGate!.id, optOutOldWh!.id]));

    expect(await deletePayload(activeMapId, oldWh!.id)).toMatchObject({
      id: oldWh!.id.toString(),
      source: mapSystemA.toString(),
      target: mapSystemB.toString(),
      cause: 'expired_swept',
      bornAt: oldWh!.createdAt.toISOString(),
      lastAliveAt: oldWh!.updatedAt.toISOString(),
      scope: 'wh',
      massStatus: oldWh!.massStatus,
      isRolling: false,
      isStatic: false,
      eolStage: 'none',
      eolAt: null,
      wasDormant: true,
      wormholeCode: null,
    });
    expect(await deletePayload(activeMapId, oldAbyssal!.id)).toMatchObject({
      cause: 'expired_swept',
      scope: 'abyssal',
      wasDormant: false,
    });

    const runRow = await lastJobRun('expired-connections');
    expect(runRow!.success).toBe(true);
    expect(runRow!.notes).toMatchObject({ deleted: 2, failed: 0 });

    await db
      .delete(apMapConnection)
      .where(inArray(apMapConnection.id, [oldGate!.id, optOutOldWh!.id]));
  });

  // ─── map-purge ────────────────────────────────────────────────────────────

  it('mapPurge hard-deletes maps past the grace window and leaves recent soft-deletes alone', async () => {
    const [ancient] = await db
      .insert(apMap)
      .values({
        scope: 'all',
        type: 'private',
        name: 'jobs-ancient-soft-delete',
        deletedAt: sql`now() - interval '40 days'`,
      })
      .returning({ id: apMap.id });
    const [recent] = await db
      .insert(apMap)
      .values({
        scope: 'all',
        type: 'private',
        name: 'jobs-recent-soft-delete',
        deletedAt: sql`now() - interval '5 days'`,
      })
      .returning({ id: apMap.id });

    await mapPurge.run(null, FAKE_HELPERS);

    const survivors = await db
      .select({ id: apMap.id })
      .from(apMap)
      .where(inArray(apMap.id, [ancient!.id, recent!.id]));
    expect(survivors.map((r) => r.id)).toEqual([recent!.id]);

    const runRow = await lastJobRun('map-purge');
    expect(runRow!.success).toBe(true);
    expect(runRow!.notes).toMatchObject({ deleted: 1 });

    await db.delete(apMap).where(eq(apMap.id, recent!.id));
  });
});

async function lastJobRun(name: string) {
  const rows = await db
    .select()
    .from(apJobRun)
    .where(eq(apJobRun.name, name))
    .orderBy(sql`${apJobRun.startedAt} desc`)
    .limit(1);
  return rows[0];
}

/** The stored `connection.delete` payload for one connection — what the zod schema let through. */
async function deletePayload(mapId: bigint, connectionId: bigint): Promise<Record<string, unknown>> {
  const [row] = await db
    .select({ payload: apMapEvent.payload })
    .from(apMapEvent)
    .where(
      and(
        eq(apMapEvent.mapId, mapId),
        eq(apMapEvent.kind, 'connection.delete'),
        sql`${apMapEvent.payload}->>'id' = ${connectionId.toString()}`,
      ),
    );
  expect(row).toBeDefined();
  return row!.payload as Record<string, unknown>;
}

async function cleanup() {
  await db.delete(apJobRun);
  // ap_map cascades remove ap_map_system / ap_map_connection / ap_map_signature / ap_map_event.
  await db
    .delete(apMap)
    .where(sql`name like 'jobs-%'`);
  await db.delete(universeSystem).where(inArray(universeSystem.id, [SYS_A, SYS_B]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
