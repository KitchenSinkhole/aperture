// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { db, pool } from '@/db/client';
import { universeActivityGrid } from '@/db/schema';
import { ACTIVITY_GRID_HOURS } from '@/lib/map/activityGrid';

// Outside the ids EVE gives to systems and corporations, and used for both here.
const ENTITY = 987600001n;
const GRID = Array.from({ length: ACTIVITY_GRID_HOURS }, (_, index) => index * 3);

const clear = () =>
  db.delete(universeActivityGrid).where(eq(universeActivityGrid.entityId, ENTITY));
const stored = () =>
  db.select().from(universeActivityGrid).where(eq(universeActivityGrid.entityId, ENTITY));

describe.skipIf(!process.env.RUN_DB_TESTS)('universe_activity_grid', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: './src/db/migrations' });
  });
  beforeEach(clear);
  afterAll(async () => {
    await clear();
    await pool.end();
  });

  it('reads a stored grid back unchanged', async () => {
    const fetchedAt = new Date('2027-01-01T12:34:56.789Z');
    const row = { entityType: 'system' as const, entityId: ENTITY, hours: GRID, fetchedAt };
    await db.insert(universeActivityGrid).values(row);
    expect(await stored()).toEqual([row]);
  });

  it('stores that an entity has no grid', async () => {
    await db.insert(universeActivityGrid).values({ entityType: 'corporation', entityId: ENTITY });
    expect(await stored()).toMatchObject([{ hours: null, fetchedAt: expect.any(Date) }]);
  });

  it('keeps a system and a corporation with the same id apart', async () => {
    await db.insert(universeActivityGrid).values([
      { entityType: 'system', entityId: ENTITY, hours: GRID },
      { entityType: 'corporation', entityId: ENTITY },
    ]);
    expect(await stored()).toHaveLength(2);
  });

  it('refuses a grid that is not a whole week', async () => {
    const short = { entityType: 'system' as const, entityId: ENTITY, hours: GRID.slice(1) };
    await expect(db.insert(universeActivityGrid).values(short)).rejects.toMatchObject({
      cause: { constraint: 'universe_activity_grid_hours_chk' },
    });
    expect(await stored()).toEqual([]);
  });
});
