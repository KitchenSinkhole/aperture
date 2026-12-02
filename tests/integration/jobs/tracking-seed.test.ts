// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq, inArray, sql } from 'drizzle-orm';
import { runMigrations } from 'graphile-worker';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapCharacterTracking,
  apMapTrackingSeed,
  apUser,
} from '@/db/schema';
import {
  seedTrackingForGainedAccess,
  seedTrackingForMap,
  setAutoTrackNewMaps,
  stopTrackingEverywhere,
} from '@/lib/jobs/tracking';

/**
 * `seedTrackingForMap` is the per-map
 * default: on the first open of a map by an account it auto-tracks all that
 * account's *active* characters, gated by the `ap_map_tracking_seed` marker so
 * it never re-seeds (an intentionally-empty selection must survive).
 * Both it and `seedTrackingForGainedAccess` skip a character whose
 * `auto_track_new_maps` is false.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test
 */
const run = process.env.RUN_DB_TESTS === '1';

const CHAR_A = 95110001n;
const CHAR_B = 95110002n;
const CHAR_KICKED = 95110003n;
const CHAR_OPTOUT = 95110004n;
const CHARS = [CHAR_A, CHAR_B, CHAR_KICKED, CHAR_OPTOUT];
const KEYS = CHARS.map((id) => `location-poll:${id}`);
const CORP = 98110001n;

/** Remove only this test's poll jobs (public API) — leaves the dev queue alone. */
async function removeOwnPollJobs(): Promise<void> {
  for (const key of KEYS) {
    await db.execute(sql`SELECT graphile_worker.remove_job(${key})`);
  }
}

async function trackedCharacterIds(mapId: bigint): Promise<bigint[]> {
  const rows = await db
    .select({ characterId: apMapCharacterTracking.characterId })
    .from(apMapCharacterTracking)
    .where(eq(apMapCharacterTracking.mapId, mapId))
    .orderBy(apMapCharacterTracking.characterId);
  return rows.map((r) => r.characterId);
}

async function pollJobCount(): Promise<number> {
  const rows = (
    await db.execute<{ count: number }>(
      sql`SELECT count(*)::int AS count FROM graphile_worker.jobs WHERE key IN (${sql.join(
        KEYS.map((k) => sql`${k}`),
        sql`, `,
      )})`,
    )
  ).rows;
  return rows[0]?.count ?? 0;
}

describe.skipIf(!run)('seedTrackingForMap / seedTrackingForGainedAccess (real Postgres)', () => {
  let userId = 0;
  let mapId = 0n;
  // A corp map every test character can view, for the access-gain path.
  let corpMapId = 0n;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    // `seedTrackingForMap` enqueues via `graphile_worker.add_job`.
    await runMigrations({ pgPool: pool });
    await db.delete(apCharacter).where(inArray(apCharacter.id, CHARS));
    await db.delete(apMap).where(inArray(apMap.name, ['track-seed', 'track-seed-corp']));
    await removeOwnPollJobs();

    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values([
      { id: CHAR_A, userId, name: 'Seed A', ownerHash: 'oh-sa', corporationId: CORP },
      { id: CHAR_B, userId, name: 'Seed B', ownerHash: 'oh-sb', corporationId: CORP },
      // A non-active character must NOT be seeded.
      { id: CHAR_KICKED, userId, name: 'Seed Kicked', ownerHash: 'oh-sk', status: 'kicked' },
      // An opted-out character must NOT be seeded by either path.
      {
        id: CHAR_OPTOUT,
        userId,
        name: 'Seed Opt-out',
        ownerHash: 'oh-so',
        corporationId: CORP,
        autoTrackNewMaps: false,
      },
    ]);
    const [m] = await db
      .insert(apMap)
      .values({ scope: 'all', type: 'private', name: 'track-seed' })
      .returning({ id: apMap.id });
    mapId = m!.id;
    const [cm] = await db
      .insert(apMap)
      .values({ scope: 'all', type: 'corp', name: 'track-seed-corp', ownerCorporationId: CORP })
      .returning({ id: apMap.id });
    corpMapId = cm!.id;
  });

  afterAll(async () => {
    await db.delete(apMapTrackingSeed).where(eq(apMapTrackingSeed.userId, userId));
    await db
      .delete(apMapCharacterTracking)
      .where(inArray(apMapCharacterTracking.characterId, CHARS));
    await db.delete(apCharacter).where(inArray(apCharacter.id, CHARS));
    await db.delete(apMap).where(inArray(apMap.id, [mapId, corpMapId]));
    await removeOwnPollJobs();
    await pool.end();
  });

  afterEach(async () => {
    await db.delete(apMapTrackingSeed).where(eq(apMapTrackingSeed.userId, userId));
    await db
      .delete(apMapCharacterTracking)
      .where(inArray(apMapCharacterTracking.characterId, CHARS));
    await db
      .update(apCharacter)
      .set({ autoTrackNewMaps: true, autoTrackNewMapsSince: null })
      .where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));
    await db
      .update(apCharacter)
      .set({ autoTrackNewMaps: false, autoTrackNewMapsSince: null })
      .where(eq(apCharacter.id, CHAR_OPTOUT));
    await removeOwnPollJobs();
  });

  it('seeds all active characters and writes the marker on first call', async () => {
    await seedTrackingForMap({ mapId, userId });

    // Only the two active opted-in characters: the kicked and opted-out ones are excluded.
    expect(await trackedCharacterIds(mapId)).toEqual([CHAR_A, CHAR_B]);

    const markers = await db
      .select({ mapId: apMapTrackingSeed.mapId })
      .from(apMapTrackingSeed)
      .where(eq(apMapTrackingSeed.userId, userId));
    expect(markers).toHaveLength(1);

    // One poll job per seeded character.
    expect(await pollJobCount()).toBe(2);
  });

  it('is a no-op on the second call (marker present) and respects an emptied selection', async () => {
    await seedTrackingForMap({ mapId, userId });
    // The user then deselects everyone on this map.
    await db
      .delete(apMapCharacterTracking)
      .where(eq(apMapCharacterTracking.mapId, mapId));

    await seedTrackingForMap({ mapId, userId });

    // No re-seed — the empty selection stands.
    expect(await trackedCharacterIds(mapId)).toEqual([]);
  });

  it('writes the marker but seeds nobody when every active character has opted out', async () => {
    await db
      .update(apCharacter)
      .set({ autoTrackNewMaps: false })
      .where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));

    await seedTrackingForMap({ mapId, userId });

    expect(await trackedCharacterIds(mapId)).toEqual([]);
    const markers = await db
      .select({ mapId: apMapTrackingSeed.mapId })
      .from(apMapTrackingSeed)
      .where(eq(apMapTrackingSeed.userId, userId));
    expect(markers).toEqual([{ mapId }]);
    expect(await pollJobCount()).toBe(0);

    // Opting back in does not track anyone on the already-opened map.
    await db
      .update(apCharacter)
      .set({ autoTrackNewMaps: true })
      .where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));
    await seedTrackingForMap({ mapId, userId });
    expect(await trackedCharacterIds(mapId)).toEqual([]);
  });

  it('seedTrackingForGainedAccess re-tracks an opted-in character on a seeded map', async () => {
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });

    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_A);

    expect(seededMapIds).toEqual([corpMapId]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_A]);
    expect(await pollJobCount()).toBe(1);
  });

  it('seedTrackingForGainedAccess adds nothing for an opted-out character', async () => {
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });

    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_OPTOUT);

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([]);
    expect(await pollJobCount()).toBe(0);
  });

  it('seedTrackingForGainedAccess does not re-track an opted-back-in character on maps opened before it opted in', async () => {
    // Opened while the character was opted out.
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });

    await setAutoTrackNewMaps(CHAR_OPTOUT, true);
    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_OPTOUT);

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([]);
  });

  it('seedTrackingForGainedAccess does not undo Stop tracking everywhere after the setting is turned back on', async () => {
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });
    await seedTrackingForGainedAccess(CHAR_A);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_A]);

    await stopTrackingEverywhere(CHAR_A);
    await setAutoTrackNewMaps(CHAR_A, true);
    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_A);

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([]);
  });

  it('seedTrackingForGainedAccess still re-tracks an opted-back-in character on maps opened after it opted in', async () => {
    await setAutoTrackNewMaps(CHAR_OPTOUT, true);
    // The marker must postdate the opt-in stamp; now() is per transaction, so this is later.
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });

    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_OPTOUT);

    expect(seededMapIds).toEqual([corpMapId]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_OPTOUT]);
  });

  it('setAutoTrackNewMaps keeps the opt-in stamp when the setting is already on', async () => {
    await setAutoTrackNewMaps(CHAR_OPTOUT, true);
    const read = async () =>
      (
        await db
          .select({ since: apCharacter.autoTrackNewMapsSince })
          .from(apCharacter)
          .where(eq(apCharacter.id, CHAR_OPTOUT))
      )[0]!.since;
    const first = await read();
    expect(first).not.toBeNull();

    await setAutoTrackNewMaps(CHAR_OPTOUT, true);
    expect(await read()).toEqual(first);
  });
});
