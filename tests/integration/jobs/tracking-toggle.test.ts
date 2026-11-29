// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { runMigrations, type Job, type JobHelpers } from 'graphile-worker';
import { db, pool } from '@/db/client';
import { apCharacter, apJobRun, apMap, apMapCharacterTracking, apUser } from '@/db/schema';
import {
  listCharacterTracking,
  startTrackingCharacter,
  stopTrackingCharacter,
  stopTrackingEverywhere,
} from '@/lib/jobs/tracking';
import { locationPoll } from '@/lib/jobs/tasks/locationPoll';
import { bus } from '@/lib/realtime/bus';
import type { ServerToClientMessage } from '@/lib/realtime/protocol';
import {
  acquireLocationPollSuiteLock,
  releaseLocationPollSuiteLock,
} from './locationPollSuiteLock';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Tracking is purely per-map: a
 * row in `ap_map_character_tracking` (map_id, character_id) is the single source
 * of truth, and there is no global `tracking_enabled` flag. The Characters panel
 * checkbox composes `startTrackingCharacter` / `stopTrackingCharacter` for ONE
 * map at a time — unlike the retired auto-follow (`trackCharactersOnMap`), they
 * never touch a character's rows on other maps.
 *
 * This file locks per-map add/remove independence, plus the account-level
 * `stopTrackingEverywhere` / `listCharacterTracking` pair. The seed-once / deselect-all
 * default lives in `tracking-seed.test.ts`; the multi-map poll fan-out lives in
 * `location-poll-jumps.test.ts`.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test
 */
const run = process.env.RUN_DB_TESTS === '1';

const CHAR_A = 95100001n;
const CHAR_B = 95100002n;
const KEY_A = `location-poll:${CHAR_A}`;
const KEY_B = `location-poll:${CHAR_B}`;
const MAP_NAMES = ['track-toggle-A', 'track-toggle-B', 'track-toggle-own', 'track-toggle-deleted'];

/** Remove only this test's poll jobs (public API) — leaves the dev queue alone. */
async function removeOwnPollJobs(): Promise<void> {
  await db.execute(sql`SELECT graphile_worker.remove_job(${KEY_A})`);
  await db.execute(sql`SELECT graphile_worker.remove_job(${KEY_B})`);
}

const byId = (x: bigint, y: bigint) => (x < y ? -1 : x > y ? 1 : 0);

async function autoTrackNewMaps(characterId: bigint): Promise<boolean | undefined> {
  const [row] = await db
    .select({ v: apCharacter.autoTrackNewMaps })
    .from(apCharacter)
    .where(eq(apCharacter.id, characterId));
  return row?.v;
}

async function trackedMapIds(characterId: bigint): Promise<bigint[]> {
  const rows = await db
    .select({ mapId: apMapCharacterTracking.mapId })
    .from(apMapCharacterTracking)
    .where(eq(apMapCharacterTracking.characterId, characterId))
    .orderBy(apMapCharacterTracking.mapId);
  return rows.map((r) => r.mapId);
}

describe.skipIf(!run)('Stage 3 per-map tracking toggle (real Postgres)', () => {
  let userId = 0;
  let mapA = 0n;
  let mapB = 0n;
  // Owned by CHAR_A, so CHAR_A can view it (mapA / mapB are unowned, so admin-only).
  let mapOwn = 0n;
  // Owned by CHAR_A but soft-deleted.
  let mapDeleted = 0n;

  beforeAll(async () => {
    // `stopTrackingEverywhere` is checked against a real `locationPoll.run` tick,
    // which writes the shared `location-poll` ap_job_run rows.
    await acquireLocationPollSuiteLock();
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    // `startTrackingCharacter` enqueues via `graphile_worker.add_job`.
    await runMigrations({ pgPool: pool });
    await db.delete(apCharacter).where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));
    await db.delete(apMap).where(inArray(apMap.name, MAP_NAMES));
    await removeOwnPollJobs();

    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values([
      { id: CHAR_A, userId, name: 'Toggle A', ownerHash: 'oh-ta' },
      { id: CHAR_B, userId, name: 'Toggle B', ownerHash: 'oh-tb' },
    ]);
    const maps = await db
      .insert(apMap)
      .values([
        { scope: 'all', type: 'private', name: 'track-toggle-A' },
        { scope: 'all', type: 'private', name: 'track-toggle-B' },
      ])
      .returning({ id: apMap.id, name: apMap.name });
    mapA = maps.find((m) => m.name === 'track-toggle-A')!.id;
    mapB = maps.find((m) => m.name === 'track-toggle-B')!.id;
    const owned = await db
      .insert(apMap)
      .values([
        { scope: 'all', type: 'private', name: 'track-toggle-own', ownerCharacterId: CHAR_A },
        {
          scope: 'all',
          type: 'private',
          name: 'track-toggle-deleted',
          ownerCharacterId: CHAR_A,
          deletedAt: new Date(),
        },
      ])
      .returning({ id: apMap.id, name: apMap.name });
    mapOwn = owned.find((m) => m.name === 'track-toggle-own')!.id;
    mapDeleted = owned.find((m) => m.name === 'track-toggle-deleted')!.id;
    // Generous timeout: a waiting file blocks on the suite lock until the holder releases.
  }, 120_000);

  afterAll(async () => {
    await db.delete(apMapCharacterTracking).where(inArray(apMapCharacterTracking.characterId, [CHAR_A, CHAR_B]));
    await db.delete(apCharacter).where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));
    await db.delete(apMap).where(inArray(apMap.id, [mapA, mapB, mapOwn, mapDeleted]));
    await removeOwnPollJobs();
    await db.delete(apJobRun).where(eq(apJobRun.name, 'location-poll'));
    await releaseLocationPollSuiteLock();
    await pool.end();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete(apMapCharacterTracking).where(inArray(apMapCharacterTracking.characterId, [CHAR_A, CHAR_B]));
    await db
      .update(apCharacter)
      .set({ autoTrackNewMaps: true })
      .where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));
    await removeOwnPollJobs();
  });

  it('startTrackingCharacter tracks a character on multiple maps simultaneously (no auto-follow)', async () => {
    const first = await startTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    const second = await startTrackingCharacter({ mapId: mapB, characterId: CHAR_A });

    expect(first).toEqual({ ok: true, alreadyTracked: false });
    expect(second).toEqual({ ok: true, alreadyTracked: false });
    // Both maps stand — opening mapB did NOT pull CHAR_A off mapA.
    const expected = [mapA, mapB].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    expect(await trackedMapIds(CHAR_A)).toEqual(expected);

    // One poll job for the character (shared job key, preserve_run_at).
    const countRows = (
      await db.execute<{ count: number }>(
        sql`SELECT count(*)::int AS count FROM graphile_worker.jobs WHERE key = ${KEY_A}`,
      )
    ).rows;
    expect(countRows[0]?.count).toBe(1);
  });

  it('startTrackingCharacter is idempotent for the same (map, character)', async () => {
    await startTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    const again = await startTrackingCharacter({ mapId: mapA, characterId: CHAR_A });

    expect(again).toEqual({ ok: true, alreadyTracked: true });
    expect(await trackedMapIds(CHAR_A)).toEqual([mapA]);
  });

  it('stopTrackingCharacter removes only the row for that one map', async () => {
    await startTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    await startTrackingCharacter({ mapId: mapB, characterId: CHAR_A });

    const stopped = await stopTrackingCharacter({ mapId: mapB, characterId: CHAR_A });

    expect(stopped).toEqual({ removed: true });
    expect(await trackedMapIds(CHAR_A)).toEqual([mapA]); // still tracked on mapA
  });

  it('per-character independence: stopping one character leaves the other untouched', async () => {
    await startTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    await startTrackingCharacter({ mapId: mapA, characterId: CHAR_B });

    await stopTrackingCharacter({ mapId: mapA, characterId: CHAR_A });

    expect(await trackedMapIds(CHAR_A)).toEqual([]);
    expect(await trackedMapIds(CHAR_B)).toEqual([mapA]);
  });

  it('stopTrackingCharacter reports removed:false when no row exists', async () => {
    const stopped = await stopTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    expect(stopped).toEqual({ removed: false });
  });

  // A live viewer's roster is fed by the tracking row (`loadMapPresence` joins
  // off it) and never corrected afterwards — once the row is gone the poll stops
  // broadcasting on this map. Without the logout the pilot lingers until refresh.
  //
  // Arranged with a direct insert rather than `startTrackingCharacter`: enqueuing
  // a real poll job hands it to whatever worker is attached to this database,
  // whose token-loss path would delete the rows out from under the assertion.
  it('stopTrackingCharacter broadcasts a characterLogout on that map only', async () => {
    await db
      .insert(apMapCharacterTracking)
      .values([
        { mapId: mapA, characterId: CHAR_A },
        { mapId: mapB, characterId: CHAR_A },
      ])
      .onConflictDoNothing();

    const onA: ServerToClientMessage[] = [];
    const onB: ServerToClientMessage[] = [];
    const unsubA = bus.subscribe(mapA, (msg) => onA.push(msg));
    const unsubB = bus.subscribe(mapB, (msg) => onB.push(msg));
    await delay(200); // let the bus register its LISTEN before pg_notify fires

    await stopTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    await delay(500); // pg_notify is fire-and-forget across connections
    unsubA();
    unsubB();

    const logouts = onA.filter((m) => m.task === 'characterLogout');
    expect(logouts).toHaveLength(1);
    const only = logouts[0]!;
    if (only.task !== 'characterLogout') throw new Error('expected characterLogout');
    expect(only.load.characterIds).toEqual([Number(CHAR_A)]);
    // mapB still tracks CHAR_A — its viewers must keep the pilot.
    expect(onB.filter((m) => m.task === 'characterLogout')).toHaveLength(0);
  });

  it('a no-op stop broadcasts nothing', async () => {
    const received: ServerToClientMessage[] = [];
    const unsubscribe = bus.subscribe(mapA, (msg) => received.push(msg));
    await delay(200);

    const stopped = await stopTrackingCharacter({ mapId: mapA, characterId: CHAR_A });
    await delay(500);
    unsubscribe();

    expect(stopped).toEqual({ removed: false });
    expect(received.filter((m) => m.task === 'characterLogout')).toHaveLength(0);
  });
  // Arranged by direct insert for the same reason as above: no poll job is
  // enqueued, so no attached worker races the assertions.
  async function trackEverywhere(): Promise<void> {
    await db
      .insert(apMapCharacterTracking)
      .values([
        { mapId: mapOwn, characterId: CHAR_A },
        { mapId: mapA, characterId: CHAR_A },
        { mapId: mapDeleted, characterId: CHAR_A },
        { mapId: mapOwn, characterId: CHAR_B },
      ])
      .onConflictDoNothing();
  }

  it('stopTrackingEverywhere deletes every row for the character, soft-deleted maps included', async () => {
    await trackEverywhere();

    const { removedMapIds } = await stopTrackingEverywhere(CHAR_A);

    expect([...removedMapIds].sort(byId)).toEqual([mapOwn, mapA, mapDeleted].sort(byId));
    expect(await trackedMapIds(CHAR_A)).toEqual([]);
    // Another character on the same account is untouched.
    expect(await trackedMapIds(CHAR_B)).toEqual([mapOwn]);
  });

  it('stopTrackingEverywhere turns auto_track_new_maps off for that character only', async () => {
    await trackEverywhere();

    await stopTrackingEverywhere(CHAR_A);

    expect(await autoTrackNewMaps(CHAR_A)).toBe(false);
    expect(await autoTrackNewMaps(CHAR_B)).toBe(true);
  });

  it('stopTrackingEverywhere broadcasts characterLogout on each live map it cleared', async () => {
    await trackEverywhere();

    const onOwn: ServerToClientMessage[] = [];
    const onA: ServerToClientMessage[] = [];
    const unsubOwn = bus.subscribe(mapOwn, (msg) => onOwn.push(msg));
    const unsubA = bus.subscribe(mapA, (msg) => onA.push(msg));
    await delay(200);

    await stopTrackingEverywhere(CHAR_A);
    await delay(500);
    unsubOwn();
    unsubA();

    for (const received of [onOwn, onA]) {
      const logouts = received.filter((m) => m.task === 'characterLogout');
      expect(logouts).toHaveLength(1);
      const only = logouts[0]!;
      if (only.task !== 'characterLogout') throw new Error('expected characterLogout');
      expect(only.load.characterIds).toEqual([Number(CHAR_A)]);
    }
  });

  it('a locationPoll tick after stopTrackingEverywhere exits with no-tracking', async () => {
    await trackEverywhere();
    await stopTrackingEverywhere(CHAR_A);

    await db.delete(apJobRun).where(eq(apJobRun.name, 'location-poll'));
    // Pin the 1-in-N success sampler so the clean exit writes its ap_job_run row.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const addJob = vi.fn(async () => ({}) as Job);
    await locationPoll.run({ characterId: CHAR_A.toString() }, { addJob } as unknown as JobHelpers);

    expect(addJob).not.toHaveBeenCalled();
    const [row] = await db
      .select()
      .from(apJobRun)
      .where(eq(apJobRun.name, 'location-poll'))
      .orderBy(desc(apJobRun.startedAt))
      .limit(1);
    expect(row!.success).toBe(true);
    expect(row!.notes).toEqual({ stopped: 'no-tracking' });
  });

  it('listCharacterTracking names only live maps the character can view', async () => {
    await trackEverywhere();

    const tracking = await listCharacterTracking(CHAR_A);

    // mapA is unviewable to CHAR_A and mapDeleted is soft-deleted: counted, not named.
    expect(tracking).toEqual({
      maps: [{ mapId: mapOwn, name: 'track-toggle-own' }],
      otherCount: 2,
    });
  });
});
