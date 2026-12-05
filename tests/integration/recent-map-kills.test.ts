// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray } from 'drizzle-orm';
import { db, pool } from '@/db/client';
import {
  apMap,
  apMapSystem,
  universeConstellation,
  universeKillmail,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { latestMapKills, recentMapKills } from '@/lib/map/recentKills';

const REGION = 98730001;
const CONSTELLATION = 98730001;
const SHOWN = 98730001;
const HIDDEN = 98730002;
const ELSEWHERE = 98730003;
const QUIET = 98730004;
const STALE = 98730005;
const BUSY = 98730006;
const SYSTEM_IDS = [SHOWN, HIDDEN, ELSEWHERE, QUIET, STALE, BUSY];
const RECENT = 987300001n;
const NEWEST = 987300002n;
const EXPIRED = 987300003n;
const IN_HIDDEN = 987300004n;
const IN_ELSEWHERE = 987300005n;
const OLD = 987300006n;
const PAST_SIX_HOURS = 987300007n;
const BUSY_IDS = Array.from({ length: 12 }, (_, i) => 987300100n + BigInt(i));
const KILL_IDS = [
  RECENT,
  NEWEST,
  EXPIRED,
  IN_HIDDEN,
  IN_ELSEWHERE,
  OLD,
  PAST_SIX_HOURS,
  ...BUSY_IDS,
];

let mapIds: bigint[] = [];

const kill = (id: bigint, systemId: number, minutesAgo: number) => ({
  id,
  hash: 'recent-kills-test',
  body: { solar_system_id: systemId },
  killmailTime: new Date(Date.now() - minutesAgo * 60_000),
});

async function cleanup() {
  await db.delete(universeKillmail).where(inArray(universeKillmail.id, KILL_IDS));
  await db.delete(apMapSystem).where(inArray(apMapSystem.systemId, SYSTEM_IDS));
  if (mapIds.length > 0) await db.delete(apMap).where(inArray(apMap.id, mapIds));
  await db.delete(universeSystem).where(inArray(universeSystem.id, SYSTEM_IDS));
  await db.delete(universeConstellation).where(inArray(universeConstellation.id, [CONSTELLATION]));
  await db.delete(universeRegion).where(inArray(universeRegion.id, [REGION]));
}

const run = process.env.RUN_DB_TESTS === '1';

describe.skipIf(!run)('recentMapKills (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await db.insert(universeRegion).values({ id: REGION, name: 'Kills Test Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Kills Test Const' });
    await db.insert(universeSystem).values(
      SYSTEM_IDS.map((id) => ({
        id,
        constellationId: CONSTELLATION,
        name: `Ktest ${id}`,
        security: 'C3',
      })),
    );
    const maps = await db
      .insert(apMap)
      .values(
        ['Kills Test Map', 'Kills Test Other'].map((name) => ({
          name,
          scope: 'all' as const,
          type: 'private' as const,
        })),
      )
      .returning({ id: apMap.id });
    mapIds = maps.map((m) => m.id);
    const [mapId, otherMapId] = mapIds as [bigint, bigint];
    await db.insert(apMapSystem).values([
      { mapId, systemId: SHOWN, visible: true },
      { mapId, systemId: HIDDEN, visible: false },
      { mapId, systemId: QUIET, visible: true },
      { mapId, systemId: STALE, visible: true },
      { mapId: otherMapId, systemId: ELSEWHERE, visible: true },
      { mapId: otherMapId, systemId: BUSY, visible: true },
    ]);
    await db
      .insert(universeKillmail)
      .values([
        kill(RECENT, SHOWN, 30),
        kill(NEWEST, SHOWN, 1),
        kill(EXPIRED, SHOWN, 61),
        kill(IN_HIDDEN, HIDDEN, 5),
        kill(IN_ELSEWHERE, ELSEWHERE, 5),
        kill(OLD, QUIET, 300),
        kill(PAST_SIX_HOURS, STALE, 361),
        ...BUSY_IDS.map((id, i) => kill(id, BUSY, i + 10)),
      ]);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it("returns the last hour's kills in the map's visible systems, newest first", async () => {
    const kills = await recentMapKills(mapIds[0]!);
    expect(kills.map((k) => [k.killmailId, k.systemId])).toEqual([
      [NEWEST.toString(), SHOWN],
      [RECENT.toString(), SHOWN],
    ]);
    expect(Date.parse(kills[0]!.killedAt)).toBeGreaterThan(Date.parse(kills[1]!.killedAt));
  });

  it("keeps only each system's newest kills up to the heat peak", async () => {
    const kills = await recentMapKills(mapIds[1]!);
    expect(kills.filter((k) => k.systemId === BUSY).map((k) => k.killmailId)).toEqual(
      BUSY_IDS.slice(0, 10).map(String),
    );
    expect(kills.filter((k) => k.systemId === ELSEWHERE)).toHaveLength(1);
  });

  it("returns each visible system's newest kill from the last six hours", async () => {
    const kills = await latestMapKills(mapIds[0]!);
    expect(kills.map((k) => [k.killmailId, k.systemId])).toEqual([
      [NEWEST.toString(), SHOWN],
      [OLD.toString(), QUIET],
    ]);
  });
});
