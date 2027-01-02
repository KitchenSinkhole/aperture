// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apMap,
  apMapSystem,
  universeActivityGrid,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { ACTIVITY_GRID_HOURS } from '@/lib/map/activityGrid';
import { primeTimeOnMap } from '@/lib/map/primeTime';
import type { ActivityGrid, MapSystemActivity } from '@/types';

const run = process.env.RUN_DB_TESTS === '1';

// One id for the region and constellation.
const FIXTURE = 98750000;
const WORMHOLE = 98750001;
const KSPACE = 98750002;
const QUIET = 98750003;
const WITHOUT_GRID = 98750004;
const UNFETCHED = 98750005;
const HIDDEN = 98750006;
const SYSTEMS = [WORMHOLE, KSPACE, QUIET, WITHOUT_GRID, UNFETCHED, HIDDEN];

const flat = (kills: number): ActivityGrid => new Array<number>(ACTIVITY_GRID_HOURS).fill(kills);
const TOO_FEW = Object.assign(flat(0), { 5: 100 });

const MAP_NAME = 'map-prime-time';
let mapId = 0n;

describe.skipIf(!run)('primeTimeOnMap (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await insertFixtures();
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it("answers with each system's own grid, and tells too few kills from not fetched", async () => {
    const rows = await primeTimeOnMap(mapId);
    expect(rows.sort((a, b) => a.systemId - b.systemId)).toEqual([
      { systemId: WORMHOLE, status: 'ready', grid: flat(2) },
      { systemId: KSPACE, status: 'ready', grid: flat(7) },
      { systemId: QUIET, status: 'tooFewKills' },
      { systemId: WITHOUT_GRID, status: 'tooFewKills' },
      { systemId: UNFETCHED, status: 'notFetched' },
    ] satisfies MapSystemActivity[]);
  });
});

async function insertFixtures() {
  await db.insert(universeRegion).values({ id: FIXTURE, name: 'Prime Time Region' });
  await db
    .insert(universeConstellation)
    .values({ id: FIXTURE, regionId: FIXTURE, name: 'Prime Time Const' });
  await db.insert(universeSystem).values(
    SYSTEMS.map((id) => ({
      id,
      constellationId: FIXTURE,
      name: `Prime Time ${id}`,
      security: id === KSPACE ? '0.0' : 'C5',
    })),
  );

  const [map] = await db
    .insert(apMap)
    .values({ name: MAP_NAME, scope: 'all', type: 'private' })
    .returning({ id: apMap.id });
  mapId = map!.id;
  await db
    .insert(apMapSystem)
    .values(SYSTEMS.map((systemId) => ({ mapId, systemId, visible: systemId !== HIDDEN })));

  await db.insert(universeActivityGrid).values([
    { systemId: WORMHOLE, hours: flat(2) },
    { systemId: KSPACE, hours: flat(7) },
    { systemId: QUIET, hours: TOO_FEW },
    { systemId: WITHOUT_GRID, hours: null },
    { systemId: HIDDEN, hours: flat(7) },
  ]);
}

async function cleanup() {
  await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
  await db.delete(universeSystem).where(eq(universeSystem.constellationId, FIXTURE));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, FIXTURE));
  await db.delete(universeRegion).where(eq(universeRegion.id, FIXTURE));
}
