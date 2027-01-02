// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray } from 'drizzle-orm';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapSystem,
  apUser,
  universeConstellation,
  universeKillmail,
  universeRegion,
  universeStargateEdge,
  universeSystem,
} from '@/db/schema';
import {
  gangsOnMap,
  iskDestroyedOnMap,
  latestMapKills,
  recentMapKills,
} from '@/lib/map/recentKills';

const REGION = 98730001;
const CONSTELLATION = 98730001;
const SHOWN = 98730001;
const HIDDEN = 98730002;
const ELSEWHERE = 98730003;
const QUIET = 98730004;
const STALE = 98730005;
const BUSY = 98730006;
const VALUED = 98730007;
const UNVALUED = 98730008;
const FOUGHT = 98730009;
const SYSTEM_IDS = [SHOWN, HIDDEN, ELSEWHERE, QUIET, STALE, BUSY, VALUED, UNVALUED, FOUGHT];
const VIEWER = 987300001n;
const OUTSIDER = 987300002n;
const VIEWER_CORP = 98730001;
const VIEWER_ALLIANCE = 99730001;
const FOREIGN_CORP = 98730002;
const RECENT = 987300001n;
const NEWEST = 987300002n;
const EXPIRED = 987300003n;
const IN_HIDDEN = 987300004n;
const IN_ELSEWHERE = 987300005n;
const OLD = 987300006n;
const PAST_SIX_HOURS = 987300007n;
const BUSY_IDS = Array.from({ length: 12 }, (_, i) => 987300100n + BigInt(i));
const VALUED_IDS = Array.from({ length: 6 }, (_, i) => 987300200n + BigInt(i));
const GANG_IDS = Array.from({ length: 6 }, (_, i) => 987300300n + BigInt(i));
const KILL_IDS = [
  RECENT,
  NEWEST,
  EXPIRED,
  IN_HIDDEN,
  IN_ELSEWHERE,
  OLD,
  PAST_SIX_HOURS,
  ...BUSY_IDS,
  ...VALUED_IDS,
  ...GANG_IDS,
];

const GATE = { x: 4386820546560, y: 1099574845440, z: 426254376960 };

let mapIds: bigint[] = [];
let userId: number | null = null;

const kill = (
  id: bigint,
  systemId: number,
  minutesAgo: number,
  totalValue: number | null = null,
) => ({
  id,
  hash: 'recent-kills-test',
  body: { solar_system_id: systemId },
  killmailTime: new Date(Date.now() - minutesAgo * 60_000),
  totalValue,
});

const gangKill = (
  id: bigint,
  systemId: number,
  minutesAgo: number,
  attackers: Record<string, number>[],
  position?: typeof GATE,
) => ({
  ...kill(id, systemId, minutesAgo),
  body: { solar_system_id: systemId, attackers, victim: { ship_type_id: 587, position } },
});

async function cleanup() {
  await db.delete(universeKillmail).where(inArray(universeKillmail.id, KILL_IDS));
  await db.delete(apMapSystem).where(inArray(apMapSystem.systemId, SYSTEM_IDS));
  if (mapIds.length > 0) await db.delete(apMap).where(inArray(apMap.id, mapIds));
  await db.delete(apCharacter).where(inArray(apCharacter.id, [VIEWER, OUTSIDER]));
  if (userId !== null) await db.delete(apUser).where(inArray(apUser.id, [userId]));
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
    await db.insert(universeStargateEdge).values([
      { fromSystemId: FOUGHT, toSystemId: QUIET, ...GATE },
      // A gate loaded without a position is left out.
      { fromSystemId: FOUGHT, toSystemId: STALE },
      { fromSystemId: QUIET, toSystemId: FOUGHT, ...GATE },
    ]);
    const maps = await db
      .insert(apMap)
      .values(
        ['Kills Test Map', 'Kills Test Other', 'Kills Test Value', 'Kills Test Gangs'].map(
          (name) => ({
            name,
            scope: 'all' as const,
            type: 'private' as const,
          }),
        ),
      )
      .returning({ id: apMap.id });
    mapIds = maps.map((m) => m.id);
    const [mapId, otherMapId, valueMapId, gangMapId] = mapIds as [bigint, bigint, bigint, bigint];
    await db.insert(apMapSystem).values([
      { mapId, systemId: SHOWN, visible: true },
      { mapId, systemId: HIDDEN, visible: false },
      { mapId, systemId: QUIET, visible: true },
      { mapId, systemId: STALE, visible: true },
      { mapId: otherMapId, systemId: ELSEWHERE, visible: true },
      { mapId: otherMapId, systemId: BUSY, visible: true },
      { mapId: valueMapId, systemId: VALUED, visible: true },
      { mapId: valueMapId, systemId: UNVALUED, visible: true },
      { mapId: valueMapId, systemId: HIDDEN, visible: false },
      { mapId: gangMapId, systemId: FOUGHT, visible: true },
      { mapId: gangMapId, systemId: HIDDEN, visible: false },
    ]);
    const [user] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = user!.id;
    await db.insert(apCharacter).values([
      {
        id: VIEWER,
        userId,
        name: 'Kills Test Viewer',
        ownerHash: 'kills-test-viewer',
        corporationId: BigInt(VIEWER_CORP),
        allianceId: BigInt(VIEWER_ALLIANCE),
      },
      { id: OUTSIDER, userId, name: 'Kills Test Outsider', ownerHash: 'kills-test-outsider' },
    ]);
    await db.insert(universeKillmail).values([
      kill(RECENT, SHOWN, 30),
      kill(NEWEST, SHOWN, 1),
      kill(EXPIRED, SHOWN, 61),
      kill(IN_HIDDEN, HIDDEN, 5),
      kill(IN_ELSEWHERE, ELSEWHERE, 5),
      kill(OLD, QUIET, 300),
      kill(PAST_SIX_HOURS, STALE, 361),
      ...BUSY_IDS.map((id, i) => kill(id, BUSY, i + 10)),
      kill(VALUED_IDS[0]!, VALUED, 5, 1_500_000_000.5),
      kill(VALUED_IDS[1]!, VALUED, 1439, 250_000_000),
      kill(VALUED_IDS[2]!, VALUED, 1441, 9_000_000_000),
      kill(VALUED_IDS[3]!, VALUED, 10, null),
      kill(VALUED_IDS[4]!, UNVALUED, 10, null),
      kill(VALUED_IDS[5]!, HIDDEN, 10, 4_000_000_000),
      gangKill(
        GANG_IDS[0]!,
        FOUGHT,
        119,
        [
          { character_id: 1, corporation_id: FOREIGN_CORP },
          { character_id: 2, corporation_id: FOREIGN_CORP },
        ],
        { ...GATE, x: GATE.x + 20_000 },
      ),
      gangKill(
        GANG_IDS[1]!,
        FOUGHT,
        20,
        [{ character_id: 2, corporation_id: FOREIGN_CORP }],
        { ...GATE, z: GATE.z - 99_000 },
      ),
      gangKill(GANG_IDS[2]!, FOUGHT, 121, [
        { character_id: 2, corporation_id: FOREIGN_CORP },
        { character_id: 3, corporation_id: FOREIGN_CORP },
      ]),
      gangKill(GANG_IDS[3]!, FOUGHT, 10, [{ character_id: 4, corporation_id: VIEWER_CORP }]),
      gangKill(GANG_IDS[4]!, FOUGHT, 10, [
        { character_id: 5, corporation_id: FOREIGN_CORP, alliance_id: VIEWER_ALLIANCE },
      ]),
      gangKill(GANG_IDS[5]!, HIDDEN, 10, [{ character_id: 6, corporation_id: FOREIGN_CORP }]),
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

  it('sums the known value of the last 24 hours per visible system', async () => {
    expect(await iskDestroyedOnMap(mapIds[2]!)).toEqual([
      { systemId: VALUED, iskDestroyed: 1_750_000_000.5 },
    ]);
  });

  it("finds the last two hours' gangs in visible systems, less the viewer's side", async () => {
    const gangs = await gangsOnMap(mapIds[3]!, VIEWER);
    expect(gangs).toEqual([
      {
        systemId: FOUGHT,
        pilots: 2,
        lastAt: expect.any(String),
        camps: [{ gate: `Ktest ${QUIET}`, pilots: 2, lastAt: gangs[0]!.lastAt }],
      },
    ]);
    expect(Date.now() - Date.parse(gangs[0]!.lastAt)).toBeGreaterThanOrEqual(20 * 60_000);
  });

  it('shows every gang to a viewer with no corporation or alliance on record', async () => {
    const gangs = await gangsOnMap(mapIds[3]!, OUTSIDER);
    expect(gangs.map((g) => g.pilots).sort()).toEqual([1, 1, 2]);
  });
});
