// No `import 'server-only'`: imported from `appWsServer.ts` on the `server.ts`
// side where the `server-only` shim does not resolve.
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { apUserApiSocketTicket } from '@/db/schema';
import { apertureConfig } from '../../../aperture.config';
import type { UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

function ticketHash(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

declare global {
  var __apertureSocketTicketCounts: Map<string, { windowStart: number; count: number }> | undefined;
}

const ticketCounts: Map<string, { windowStart: number; count: number }> =
  globalThis.__apertureSocketTicketCounts ?? new Map();
globalThis.__apertureSocketTicketCounts = ticketCounts;

function rollTicketWindow(tokenKey: string, now: number): { windowStart: number; count: number } {
  const windowMs = apertureConfig.USER_API_RATE_WINDOW_MS;
  const start = Math.floor(now / windowMs) * windowMs;
  let entry = ticketCounts.get(tokenKey);
  if (!entry || entry.windowStart !== start) {
    entry = { windowStart: start, count: 0 };
    ticketCounts.set(tokenKey, entry);
  }
  return entry;
}

export function socketTicketsIssuedThisWindow(tokenId: bigint, now: number = Date.now()): number {
  return rollTicketWindow(tokenId.toString(), now).count;
}

type TicketConsumeRow = { tokenId: bigint; mapId: bigint };

/**
 * Mints a single-use ticket for `GET /ws/app?ticket=`. Counts against REST
 * rate limits at the route wrapper; also enforces `USER_API_SOCKET_TICKETS_MAX_PER_TOKEN`.
 */
export async function mintUserApiSocketTicket(
  record: UserApiTokenRecord,
): Promise<UserApiMutationOutcome> {
  const window = rollTicketWindow(record.token.id.toString(), Date.now());
  if (window.count >= apertureConfig.USER_API_SOCKET_TICKETS_MAX_PER_TOKEN) {
    return {
      ok: false,
      status: 429,
      code: 'rate_limited',
      error: 'Too many socket tickets requested. Wait before requesting another.',
    };
  }
  window.count += 1;
  const raw = randomBytes(32).toString('base64url');
  const hash = ticketHash(raw);
  const expiresAt = new Date(Date.now() + apertureConfig.USER_API_SOCKET_TICKET_TTL_MS);
  try {
    await db.insert(apUserApiSocketTicket).values({
      ticketHash: hash,
      tokenId: record.token.id,
      mapId: record.map.id,
      expiresAt,
    });
  } catch (err) {
    window.count -= 1;
    throw err;
  }
  return {
    ok: true,
    data: { ticket: raw, expiresAt: expiresAt.toISOString() },
  };
}

/** Consumes a ticket on upgrade; returns the bound token and map or null. */
export async function consumeUserApiSocketTicket(
  rawTicket: string,
): Promise<TicketConsumeRow | null> {
  const hash = ticketHash(rawTicket);
  const [row] = await db
    .update(apUserApiSocketTicket)
    .set({ consumedAt: sql`now()` })
    .where(
      and(
        eq(apUserApiSocketTicket.ticketHash, hash),
        isNull(apUserApiSocketTicket.consumedAt),
        sql`${apUserApiSocketTicket.expiresAt} > now()`,
      ),
    )
    .returning({
      tokenId: apUserApiSocketTicket.tokenId,
      mapId: apUserApiSocketTicket.mapId,
    });
  return row ?? null;
}