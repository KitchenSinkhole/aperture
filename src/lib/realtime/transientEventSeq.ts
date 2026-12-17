import { sql } from 'drizzle-orm';
import { db } from '@/db/client';

/**
 * Monotonic event numbers for direct `pg_notify` streams (pilots, mass log,
 * kills) so linked apps can dedupe and order them on one socket.
 */
export async function nextTransientEventId(): Promise<number> {
  const result = await db.execute<{ n: string }>(
    sql`SELECT nextval('ap_realtime_transient_event_seq')::bigint AS n`,
  );
  return Number(result.rows[0]?.n ?? '0');
}