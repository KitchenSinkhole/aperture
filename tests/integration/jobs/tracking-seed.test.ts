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
  snapshotSeededMapAccess,
  stopTrackingCharacter,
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
const OTHER_CORP = 98110002n;

/** Move characters between corps, as a refreshed affiliation would. */
async function setCorp(ids: bigint[], corporationId: bigint): Promise<void> {
  await db.update(apCharacter).set({ corporationId }).where(inArray(apCharacter.id, ids));
}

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
      .set({ autoTrackNewMaps: true })
      .where(inArray(apCharacter.id, [CHAR_A, CHAR_B]));
    await db
      .update(apCharacter)
      .set({ autoTrackNewMaps: false })
      .where(eq(apCharacter.id, CHAR_OPTOUT));
    await setCorp([CHAR_A, CHAR_B, CHAR_OPTOUT], CORP);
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

  it('snapshotSeededMapAccess lists the seeded maps the character can view', async () => {
    await db.insert(apMapTrackingSeed).values([
      { mapId, userId },
      { mapId: corpMapId, userId },
    ]);

    // The unowned map is admin-only, so only the corp map is viewable.
    expect([...(await snapshotSeededMapAccess(CHAR_A))]).toEqual([corpMapId]);
    await setCorp([CHAR_A], OTHER_CORP);
    expect([...(await snapshotSeededMapAccess(CHAR_A))]).toEqual([]);
  });

  it('seedTrackingForGainedAccess tracks a character on a seeded map it has regained', async () => {
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });
    await setCorp([CHAR_A], OTHER_CORP);
    const before = await snapshotSeededMapAccess(CHAR_A);
    await setCorp([CHAR_A], CORP);

    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_A, before);

    expect(seededMapIds).toEqual([corpMapId]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_A]);
    expect(await pollJobCount()).toBe(1);
  });

  it('seedTrackingForGainedAccess tracks a character new to the account on every seeded map it can view', async () => {
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });

    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_A, new Set());

    expect(seededMapIds).toEqual([corpMapId]);
  });

  it('seedTrackingForGainedAccess adds nothing for an opted-out character', async () => {
    await db.insert(apMapTrackingSeed).values({ mapId: corpMapId, userId });

    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_OPTOUT, new Set());

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([]);
    expect(await pollJobCount()).toBe(0);
  });

  it('seedTrackingForGainedAccess keeps a per-map untick while the character keeps access', async () => {
    await seedTrackingForMap({ mapId: corpMapId, userId });
    await stopTrackingCharacter({ mapId: corpMapId, characterId: CHAR_A });

    // A re-login with no affiliation change: the map was viewable before and after.
    const before = await snapshotSeededMapAccess(CHAR_A);
    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_A, before);

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_B]);
  });

  it('seedTrackingForGainedAccess does not track an opted-back-in character on a map it kept access to', async () => {
    // Opened while the character was opted out.
    await seedTrackingForMap({ mapId: corpMapId, userId });
    await setAutoTrackNewMaps(CHAR_OPTOUT, true);

    const before = await snapshotSeededMapAccess(CHAR_OPTOUT);
    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_OPTOUT, before);

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_A, CHAR_B]);
  });

  it('seedTrackingForGainedAccess does not undo Stop tracking everywhere after the setting is turned back on', async () => {
    await seedTrackingForMap({ mapId: corpMapId, userId });
    await stopTrackingEverywhere(CHAR_A);
    await setAutoTrackNewMaps(CHAR_A, true);

    const before = await snapshotSeededMapAccess(CHAR_A);
    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_A, before);

    expect(seededMapIds).toEqual([]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_B]);
  });

  it('seedTrackingForGainedAccess treats a regained map as new, whatever was selected on it before', async () => {
    // Opened while opted out, so never tracked there; then opted back in.
    await seedTrackingForMap({ mapId: corpMapId, userId });
    await setAutoTrackNewMaps(CHAR_OPTOUT, true);

    await setCorp([CHAR_OPTOUT], OTHER_CORP);
    const before = await snapshotSeededMapAccess(CHAR_OPTOUT);
    await setCorp([CHAR_OPTOUT], CORP);
    const { seededMapIds } = await seedTrackingForGainedAccess(CHAR_OPTOUT, before);

    expect(seededMapIds).toEqual([corpMapId]);
    expect(await trackedCharacterIds(corpMapId)).toEqual([CHAR_A, CHAR_B, CHAR_OPTOUT]);
  });
});
