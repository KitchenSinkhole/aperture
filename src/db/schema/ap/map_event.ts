import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { apCharacter } from './character';
import { apMap } from './map';

// The single append-only audit log for every map mutation. Every mutation lands
// as exactly one INSERT here; an AFTER INSERT trigger fires
// `pg_notify('map:'||map_id, payload)` to drive realtime fan-out (the WS server
// LISTENs on those channels).
//
// PARTITIONED MONTHLY by `occurred_at` via pg_partman — Drizzle can't emit
// partitioned DDL, so the migration (0004_map_schema.sql) hand-writes the
// `PARTITION BY RANGE` table and the `partman.create_parent` call. This Drizzle
// definition exists only for type inference and FK resolution; the partition
// key must be part of the PK, hence the composite `(id, occurred_at)`.
export const apMapEvent = pgTable(
  'ap_map_event',
  {
    id: bigserial('id', { mode: 'bigint' }),
    mapId: bigint('map_id', { mode: 'bigint' })
      .notNull()
      .references(() => apMap.id, { onDelete: 'cascade' }),
    // SET NULL: erasing a character must not cascade-wipe map history.
    characterId: bigint('character_id', { mode: 'bigint' }).references(() => apCharacter.id, {
      onDelete: 'set null',
    }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    kind: text('kind').notNull(),
    payload: jsonb('payload'),
    // The columns below serve the audit log only. The notify trigger publishes
    // `payload` alone, so they never reach a client and don't count against the
    // 8 KB `pg_notify` ceiling.
    subjectId: bigint('subject_id', { mode: 'bigint' }),
    systemIds: bigint('system_ids', { mode: 'bigint' }).array().notNull().default(sql`'{}'`),
    changed: text('changed').array().notNull().default(sql`'{}'`),
    searchText: text('search_text'),
    audit: jsonb('audit'),
    // Set by `tg_map_event_actor_erased` when the FK clears `character_id`, which
    // would otherwise make a pilot's change look like automation.
    actorErased: boolean('actor_erased').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.id, t.occurredAt] }),
    index('ap_map_event_subject_idx')
      .on(t.mapId, t.subjectId, t.occurredAt)
      .where(sql`${t.subjectId} IS NOT NULL`),
    index('ap_map_event_system_ids_idx').using('gin', t.systemIds),
    index('ap_map_event_changed_idx').using('gin', t.changed),
    index('ap_map_event_search_text_idx').using('gin', t.searchText.op('gin_trgm_ops')),
  ],
);
