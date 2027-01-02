import { sql } from 'drizzle-orm';
import { bigint, check, integer, pgEnum, pgTable, primaryKey, timestamp } from 'drizzle-orm/pg-core';

/** What a `universe_activity_grid` row describes. */
export const activityGridEntity = pgEnum('activity_grid_entity', ['system', 'corporation']);

// Cache of zKillboard's weekly kill grids. No FK on `entity_id`: it names a
// system or a corporation depending on `entity_type`.
export const universeActivityGrid = pgTable(
  'universe_activity_grid',
  {
    entityType: activityGridEntity('entity_type').notNull(),
    entityId: bigint('entity_id', { mode: 'bigint' }).notNull(),
    // Null records that zKillboard has no grid, so the entity is not asked for again at once.
    hours: integer('hours').array(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.entityType, t.entityId] }),
    check('universe_activity_grid_hours_chk', sql`cardinality(${t.hours}) = 168`),
  ],
);
