// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapSystem,
  apStructure,
  apUser,
  universeActivityGrid,
  universeCategory,
  universeConstellation,
  universeCorporation,
  universeGroup,
  universeRegion,
  universeSystem,
  universeType,
} from '@/db/schema';
import { ACTIVITY_GRID_HOURS } from '@/lib/map/activityGrid';
import { primeTimeOnMap } from '@/lib/map/primeTime';
import type { ActivityGrid, MapSystemActivity } from '@/types';

const run = process.env.RUN_DB_TESTS === '1';

// One id for the region, constellation, category, group and type.
const FIXTURE = 98750000;
const OWNED = 98750001;
const NO_OWNER_GRID = 98750002;
const QUIET = 98750003;
const KSPACE = 98750004;
const UNFETCHED = 98750005;
const OWNER_PENDING = 98750006;
const HIDDEN = 98750007;
const SYSTEMS = [OWNED, NO_OWNER_GRID, QUIET, KSPACE, UNFETCHED, OWNER_PENDING, HIDDEN];

const ALPHA = 98750011n;
const BETA = 98750012n;
const WITHOUT_GRID = 98750013n;
const NOT_ASKED = 98750014n;
const SECRET = 98750015n;
const SECRET_NOT_ASKED = 98750016n;
const OWNERS = [ALPHA, BETA, WITHOUT_GRID, NOT_ASKED, SECRET, SECRET_NOT_ASKED];
const nameOf = (id: bigint) => `Prime Time Corp ${id}`;

const OUR_CORP = 98750021n;
const OTHER_CORP = 98750022n;
const MEMBER = 98750031n;
const GUEST = 98750032n;
const ADMIN = 98750033n;
const CHARACTERS = [MEMBER, GUEST, ADMIN];

const flat = (kills: number): ActivityGrid => new Array<number>(ACTIVITY_GRID_HOURS).fill(kills);
const TOO_FEW = Object.assign(flat(0), { 5: 100 });

const MAP_NAME = 'map-prime-time';
let userId = 0;
let mapId = 0n;

const structure = (systemId: number, owner: bigint | null, scopeCorporationId = OUR_CORP) => ({
  systemId,
  ownerCorporationId: owner,
  name: 'Prime Time Structure',
  structureTypeId: FIXTURE,
  scope: 'corp' as const,
  scopeCorporationId,
});

const ready = (systemId: number, kills: number, owners: bigint[] = []): MapSystemActivity => ({
  systemId,
  status: 'ready',
  grid: flat(kills),
  corporations: owners.map(nameOf),
});

async function read(viewer: bigint) {
  const rows = await primeTimeOnMap(mapId, viewer);
  return rows.sort((a, b) => a.systemId - b.systemId);
}

describe.skipIf(!run)('primeTimeOnMap (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await insertFixtures();
  });

  afterEach(async () => {
    await db
      .delete(apStructure)
      .where(inArray(apStructure.ownerCorporationId, [SECRET, SECRET_NOT_ASKED]));
  });

  afterAll(async () => {
    await cleanup();
    if (userId) await db.delete(apUser).where(eq(apUser.id, userId));
    await pool.end();
  });

  it('takes each system from the right source, and tells too few kills from not fetched', async () => {
    expect(await read(MEMBER)).toEqual([
      // Alpha owns two structures there and counts once.
      ready(OWNED, 2 + 3, [ALPHA, BETA]),
      ready(NO_OWNER_GRID, 7),
      { systemId: QUIET, status: 'tooFewKills' },
      ready(KSPACE, 7),
      { systemId: UNFETCHED, status: 'notFetched' },
      { systemId: OWNER_PENDING, status: 'notFetched' },
    ]);
  });

  it('is not changed by owners of structures the viewer cannot read', async () => {
    const before = await read(MEMBER);
    await db
      .insert(apStructure)
      .values(
        SYSTEMS.flatMap((id) => [
          structure(id, SECRET, OTHER_CORP),
          structure(id, SECRET_NOT_ASKED, OTHER_CORP),
        ]),
      );
    expect(await read(MEMBER)).toEqual(before);

    // The same structures do count for somebody who can read them.
    const asAdmin = await read(ADMIN);
    expect(asAdmin[0]).toEqual(ready(OWNED, 2 + 3 + 50, [ALPHA, BETA, SECRET]));
    expect(asAdmin[2]).toEqual(ready(QUIET, 50, [SECRET]));
  });

  it("gives a guest on the map the systems' own grids only", async () => {
    await db.insert(apStructure).values(structure(QUIET, SECRET, OTHER_CORP));
    expect(await read(GUEST)).toEqual([
      ready(OWNED, 7),
      ready(NO_OWNER_GRID, 7),
      { systemId: QUIET, status: 'tooFewKills' },
      ready(KSPACE, 7),
      { systemId: UNFETCHED, status: 'notFetched' },
      { systemId: OWNER_PENDING, status: 'tooFewKills' },
    ]);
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
  await db.insert(universeCategory).values({ id: FIXTURE, name: 'Prime Time Cat' });
  await db
    .insert(universeGroup)
    .values({ id: FIXTURE, categoryId: FIXTURE, name: 'Prime Time Grp' });
  await db.insert(universeType).values({ id: FIXTURE, groupId: FIXTURE, name: 'Prime Time Type' });
  await db.insert(universeCorporation).values(OWNERS.map((id) => ({ id, name: nameOf(id) })));

  const [user] = await db.insert(apUser).values({}).returning({ id: apUser.id });
  userId = user!.id;
  await db.insert(apCharacter).values(
    CHARACTERS.map((id) => ({
      id,
      userId,
      name: `Prime Time ${id}`,
      ownerHash: `hash-${id}`,
      corporationId: id === MEMBER ? OUR_CORP : OTHER_CORP,
      authzLevel: id === ADMIN ? ('admin' as const) : ('member' as const),
    })),
  );

  const [map] = await db
    .insert(apMap)
    .values({ name: MAP_NAME, scope: 'all', type: 'corp', ownerCorporationId: OUR_CORP })
    .returning({ id: apMap.id });
  mapId = map!.id;
  await db
    .insert(apMapSystem)
    .values(SYSTEMS.map((systemId) => ({ mapId, systemId, visible: systemId !== HIDDEN })));

  await db
    .insert(apStructure)
    .values([
      structure(OWNED, BETA),
      structure(OWNED, ALPHA),
      structure(OWNED, ALPHA),
      structure(OWNED, null),
      structure(NO_OWNER_GRID, WITHOUT_GRID),
      structure(KSPACE, ALPHA),
      structure(OWNER_PENDING, NOT_ASKED),
    ]);

  const grid = (
    entityType: 'system' | 'corporation',
    id: number | bigint,
    hours: ActivityGrid | null,
  ) => ({
    entityType,
    entityId: BigInt(id),
    hours,
  });
  await db.insert(universeActivityGrid).values([
    grid('system', OWNED, flat(7)),
    grid('system', NO_OWNER_GRID, flat(7)),
    grid('system', QUIET, TOO_FEW),
    grid('system', KSPACE, flat(7)),
    grid('system', OWNER_PENDING, null),
    grid('corporation', ALPHA, flat(2)),
    grid('corporation', BETA, flat(3)),
    grid('corporation', WITHOUT_GRID, null),
    grid('corporation', SECRET, flat(50)),
    // Same id as a system, but not that system.
    grid('corporation', UNFETCHED, flat(9)),
  ]);
}

async function cleanup() {
  await db
    .delete(universeActivityGrid)
    .where(inArray(universeActivityGrid.entityId, [...SYSTEMS.map(BigInt), ...OWNERS]));
  await db.delete(apStructure).where(eq(apStructure.structureTypeId, FIXTURE));
  await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
  await db.delete(apCharacter).where(inArray(apCharacter.id, CHARACTERS));
  await db.delete(universeCorporation).where(inArray(universeCorporation.id, OWNERS));
  await db.delete(universeType).where(eq(universeType.id, FIXTURE));
  await db.delete(universeGroup).where(eq(universeGroup.id, FIXTURE));
  await db.delete(universeCategory).where(eq(universeCategory.id, FIXTURE));
  await db.delete(universeSystem).where(eq(universeSystem.constellationId, FIXTURE));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, FIXTURE));
  await db.delete(universeRegion).where(eq(universeRegion.id, FIXTURE));
}
