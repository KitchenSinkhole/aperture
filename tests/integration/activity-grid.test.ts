// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { db, pool } from '@/db/client';
import {
  universeActivityGrid,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { ACTIVITY_GRID_HOURS } from '@/lib/map/activityGrid';

// One id for the region, constellation and system.
const FIXTURE = 98760001;
const GRID = Array.from({ length: ACTIVITY_GRID_HOURS }, (_, index) => index * 3);

const stored = () =>
  db.select().from(universeActivityGrid).where(eq(universeActivityGrid.systemId, FIXTURE));

async function clear() {
  await db.delete(universeSystem).where(eq(universeSystem.id, FIXTURE));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, FIXTURE));
  await db.delete(universeRegion).where(eq(universeRegion.id, FIXTURE));
}

describe.skipIf(!process.env.RUN_DB_TESTS)('universe_activity_grid', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: './src/db/migrations' });
  });
  beforeEach(async () => {
    await clear();
    await db.insert(universeRegion).values({ id: FIXTURE, name: 'Weekly Grid Region' });
    await db
      .insert(universeConstellation)
      .values({ id: FIXTURE, regionId: FIXTURE, name: 'Weekly Grid Const' });
    await db
      .insert(universeSystem)
      .values({ id: FIXTURE, constellationId: FIXTURE, name: 'Weekly Grid System' });
  });
  afterAll(async () => {
    await clear();
    await pool.end();
  });

  it('reads a stored grid back unchanged', async () => {
    const row = {
      systemId: FIXTURE,
      hours: GRID,
      fetchedAt: new Date('2027-01-01T12:34:56.789Z'),
    };
    await db.insert(universeActivityGrid).values(row);
    expect(await stored()).toEqual([row]);
  });

  it('stores that a system has no grid', async () => {
    await db.insert(universeActivityGrid).values({ systemId: FIXTURE });
    expect(await stored()).toMatchObject([{ hours: null, fetchedAt: expect.any(Date) }]);
  });

  it('refuses a grid that is not a whole week', async () => {
    const short = { systemId: FIXTURE, hours: GRID.slice(1) };
    await expect(db.insert(universeActivityGrid).values(short)).rejects.toMatchObject({
      cause: { constraint: 'universe_activity_grid_hours_chk' },
    });
    expect(await stored()).toEqual([]);
  });

  it('drops the grid of a system that is deleted', async () => {
    await db.insert(universeActivityGrid).values({ systemId: FIXTURE, hours: GRID });
    await db.delete(universeSystem).where(eq(universeSystem.id, FIXTURE));
    expect(await stored()).toEqual([]);
  });
});
