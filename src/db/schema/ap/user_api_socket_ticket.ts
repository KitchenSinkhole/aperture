import { bigint, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { apMap } from './map';
import { apMapApiToken } from './map_api_token';

/**
 * Single-use, short-lived tickets that bind a WebSocket upgrade on `/ws/app` to
 * one live user API token. Only the sha256 hex digest is stored.
 */
export const apUserApiSocketTicket = pgTable(
  'ap_user_api_socket_ticket',
  {
    ticketHash: text('ticket_hash').primaryKey(),
    tokenId: bigint('token_id', { mode: 'bigint' })
      .notNull()
      .references(() => apMapApiToken.id, { onDelete: 'cascade' }),
    mapId: bigint('map_id', { mode: 'bigint' })
      .notNull()
      .references(() => apMap.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ap_user_api_socket_ticket_token_id_idx').on(t.tokenId),
    index('ap_user_api_socket_ticket_expires_at_idx').on(t.expiresAt),
  ],
);