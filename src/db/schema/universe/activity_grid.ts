import { sql } from 'drizzle-orm';
import { check, integer, pgTable, timestamp } from 'drizzle-orm/pg-core';
import { universeSystem } from './geography';

// Cache of zKillboard's weekly kill grids.
export const universeActivityGrid = pgTable(
  'universe_activity_grid',
  {
    systemId: integer('system_id')
      .primaryKey()
      .references(() => universeSystem.id, { onDelete: 'cascade' }),
    // Null records that zKillboard has no grid, so the system is not asked for again at once.
    hours: integer('hours').array(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('universe_activity_grid_hours_chk', sql`cardinality(${t.hours}) = 168`)],
);
