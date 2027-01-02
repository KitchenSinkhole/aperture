import {
  type AnyPgColumn,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
} from 'drizzle-orm/pg-core';

export const universeRegion = pgTable('universe_region', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
});

export const universeConstellation = pgTable('universe_constellation', {
  id: integer('id').primaryKey(),
  regionId: integer('region_id')
    .notNull()
    .references(() => universeRegion.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  x: doublePrecision('x'),
  y: doublePrecision('y'),
  z: doublePrecision('z'),
});

export const universeSystem = pgTable('universe_system', {
  id: integer('id').primaryKey(),
  constellationId: integer('constellation_id')
    .notNull()
    .references(() => universeConstellation.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  security: text('security'),
  trueSec: doublePrecision('true_sec'),
  securityStatus: doublePrecision('security_status'),
  securityClass: text('security_class'),
  effect: text('effect'),
  x: doublePrecision('x'),
  y: doublePrecision('y'),
  z: doublePrecision('z'),
  // Nearest configured trade hub reachable via a high-sec-only gate route within
  // the hub's proximity radius; null when no hub qualifies. Derived at SDE
  // ingest by `computeHubProximity`, not raw CCP data.
  nearestTradeHubId: integer('nearest_trade_hub_id').references(
    (): AnyPgColumn => universeSystem.id,
    { onDelete: 'set null' },
  ),
  nearestTradeHubJumps: integer('nearest_trade_hub_jumps'),
});

export const universeStargateEdge = pgTable(
  'universe_stargate_edge',
  {
    fromSystemId: integer('from_system_id')
      .notNull()
      .references(() => universeSystem.id, { onDelete: 'cascade' }),
    toSystemId: integer('to_system_id')
      .notNull()
      .references(() => universeSystem.id, { onDelete: 'cascade' }),
    // Where the gate stands in `from`, in metres from its sun.
    x: doublePrecision('x'),
    y: doublePrecision('y'),
    z: doublePrecision('z'),
  },
  (t) => [
    primaryKey({ columns: [t.fromSystemId, t.toSystemId] }),
    index('universe_stargate_edge_to_idx').on(t.toSystemId),
  ],
);
