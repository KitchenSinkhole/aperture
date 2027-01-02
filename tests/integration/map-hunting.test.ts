// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { inArray } from 'drizzle-orm';
import { db, pool } from '@/db/client';
import {
  apMap,
  apMapSystem,
  apSystemStats,
  universeConstellation,
  universeRegion,
  universeStargateEdge,
  universeSystem,
} from '@/db/schema';
import { loadGateGraph } from '@/lib/map/gateGraph';
import { huntingOnMap, resetHuntingSnapshot } from '@/lib/map/hunting';

vi.mock('@/lib/map/gateGraph', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/map/gateGraph')>();
  return { ...actual, loadGateGraph: vi.fn(actual.loadGateGraph) };
});

const REGION = 98740001;
const CONSTELLATION = 98740001;
// Gates run EXIT - HIGH - PREY.
const EXIT = 98740001;
const HIGH = 98740002;
const PREY = 98740003;
const WORMHOLE = 98740004;
const HIDDEN = 98740005;
const SYSTEMS = [
  { id: EXIT, security: '0.0' },
  { id: HIGH, security: 'H' },
  { id: PREY, security: 'L' },
  { id: WORMHOLE, security: 'C3' },
  { id: HIDDEN, security: 'L' },
];
const SYSTEM_IDS = SYSTEMS.map((s) => s.id);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// Tomorrow noon: its partition exists, and no real row can be newer than the fixtures.
const T0 = (Math.floor(Date.now() / (24 * HOUR)) + 1) * 24 * HOUR + 12 * HOUR;

let mapIds: bigint[] = [];

const stats = (systemId: number, hour: number, factionKills: number) => ({
  systemId,
  hourBucket: new Date(hour),
  factionKills,
});

async function cleanup() {
  await db.delete(apSystemStats).where(inArray(apSystemStats.systemId, SYSTEM_IDS));
  await db.delete(apMapSystem).where(inArray(apMapSystem.systemId, SYSTEM_IDS));
  if (mapIds.length > 0) await db.delete(apMap).where(inArray(apMap.id, mapIds));
  await db
    .delete(universeStargateEdge)
    .where(inArray(universeStargateEdge.fromSystemId, SYSTEM_IDS));
  await db.delete(universeSystem).where(inArray(universeSystem.id, SYSTEM_IDS));
  await db.delete(universeConstellation).where(inArray(universeConstellation.id, [CONSTELLATION]));
  await db.delete(universeRegion).where(inArray(universeRegion.id, [REGION]));
}

const run = process.env.RUN_DB_TESTS === '1';

describe.skipIf(!run)('huntingOnMap (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await db.insert(universeRegion).values({ id: REGION, name: 'Hunting Test Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Hunting Test Const' });
    await db.insert(universeSystem).values(
      SYSTEMS.map((s) => ({ ...s, constellationId: CONSTELLATION, name: `Htest ${s.id}` })),
    );
    await db.insert(universeStargateEdge).values([
      { fromSystemId: EXIT, toSystemId: HIGH },
      { fromSystemId: HIGH, toSystemId: PREY },
    ]);
    const maps = await db
      .insert(apMap)
      .values(
        ['Hunting Test Map', 'Hunting Test Wormhole'].map((name) => ({
          name,
          scope: 'all' as const,
          type: 'private' as const,
        })),
      )
      .returning({ id: apMap.id });
    mapIds = maps.map((m) => m.id);
    const [mapId, wormholeMapId] = mapIds as [bigint, bigint];
    await db.insert(apMapSystem).values([
      { mapId, systemId: EXIT, visible: true },
      { mapId, systemId: HIGH, visible: true },
      { mapId, systemId: WORMHOLE, visible: true },
      { mapId, systemId: HIDDEN, visible: false },
      { mapId: wormholeMapId, systemId: WORMHOLE, visible: true },
    ]);
  });

  beforeEach(async () => {
    resetHuntingSnapshot();
    vi.mocked(loadGateGraph).mockClear();
    await db.delete(apSystemStats).where(inArray(apSystemStats.systemId, SYSTEM_IDS));
    await db.insert(apSystemStats).values([
      stats(EXIT, T0 - HOUR, 9000),
      stats(PREY, T0 - HOUR, 9000),
      stats(PREY, T0, 300),
      stats(HIGH, T0, 5000),
    ]);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  const prey = (jumps: number, score: number) => ({
    systemId: PREY,
    systemName: `Htest ${PREY}`,
    jumps,
    npcKills: 300,
    score: expect.closeTo(score),
  });

  it('scores the visible k-space systems by the newest hour, without highsec kills', async () => {
    const { hour, systems } = await huntingOnMap(mapIds[0]!, T0 + 30 * MINUTE);
    expect(hour).toBe(new Date(T0).toISOString());
    expect(systems.sort((a, b) => a.systemId - b.systemId)).toEqual([
      { systemId: EXIT, score: expect.closeTo(200), targets: [prey(2, 200)] },
      { systemId: HIGH, score: expect.closeTo(250), targets: [prey(1, 250)] },
    ]);
  });

  it('lists nothing for a map with only J-space, but says which hour it read', async () => {
    expect(await huntingOnMap(mapIds[1]!, T0 + 30 * MINUTE)).toEqual({
      hour: new Date(T0).toISOString(),
      systems: [],
    });
  });

  it.each(['kept in process', 'read afresh'])(
    'gives no scores once the data %s is over three hours old',
    async (how) => {
      const at = async (now: number) => {
        if (how === 'read afresh') resetHuntingSnapshot();
        return huntingOnMap(mapIds[0]!, now);
      };
      expect((await at(T0 + 3 * HOUR)).systems).toHaveLength(2);
      expect(await at(T0 + 3 * HOUR + 1)).toEqual({ hour: null, systems: [] });
    },
  );

  it('loads the gate graph once per new hour, for all maps', async () => {
    const hours = async (now: number) =>
      (await Promise.all(mapIds.map((id) => huntingOnMap(id, now)))).map((h) => h.hour);
    const both = (ms: number) => Array(2).fill(new Date(ms).toISOString());

    expect(await hours(T0 + 30 * MINUTE)).toEqual(both(T0));
    expect(await hours(T0 + 70 * MINUTE)).toEqual(both(T0));
    expect(loadGateGraph).toHaveBeenCalledTimes(1);

    await db.insert(apSystemStats).values(stats(PREY, T0 + HOUR, 40));
    expect(await hours(T0 + 70 * MINUTE + 59_000)).toEqual(both(T0));
    expect(await hours(T0 + 71 * MINUTE)).toEqual(both(T0 + HOUR));
    expect(loadGateGraph).toHaveBeenCalledTimes(2);
  });
});
