import 'server-only';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapSystem, universeKillmail } from '@/db/schema';
import { KILL_HEAT_PEAK, KILL_HEAT_WINDOW_MS, LATEST_KILL_WINDOW_MS } from '@/lib/map/killHeat';
import type { RecentMapKill } from '@/types';

const killColumns = {
  id: universeKillmail.id,
  systemId: apMapSystem.systemId,
  killedAt: universeKillmail.killmailTime,
};

const onMapSince = (mapId: bigint, windowMs: number) =>
  and(
    eq(apMapSystem.mapId, mapId),
    eq(apMapSystem.visible, true),
    gte(universeKillmail.killmailTime, new Date(Date.now() - windowMs)),
  );

const toKill = (r: { id: bigint; systemId: number; killedAt: Date }): RecentMapKill => ({
  killmailId: r.id.toString(),
  systemId: r.systemId,
  killedAt: r.killedAt.toISOString(),
});

/**
 * Cached kills in the map's visible systems within the last hour, newest first,
 * up to the `KILL_HEAT_PEAK` newest of each system.
 */
export async function recentMapKills(mapId: bigint): Promise<RecentMapKill[]> {
  const ranked = db
    .select({
      ...killColumns,
      rank: sql<number>`row_number() over (partition by ${apMapSystem.systemId} order by ${universeKillmail.killmailTime} desc)`.as(
        'rank',
      ),
    })
    .from(apMapSystem)
    .innerJoin(universeKillmail, eq(universeKillmail.solarSystemId, apMapSystem.systemId))
    .where(onMapSince(mapId, KILL_HEAT_WINDOW_MS))
    .as('ranked');
  const rows = await db
    .select({ id: ranked.id, systemId: ranked.systemId, killedAt: ranked.killedAt })
    .from(ranked)
    .where(lte(ranked.rank, KILL_HEAT_PEAK))
    .orderBy(desc(ranked.killedAt));
  return rows.map(toKill);
}

/** The newest cached kill of each of the map's visible systems within the last six hours. */
export async function latestMapKills(mapId: bigint): Promise<RecentMapKill[]> {
  const rows = await db
    .selectDistinctOn([apMapSystem.systemId], killColumns)
    .from(apMapSystem)
    .innerJoin(universeKillmail, eq(universeKillmail.solarSystemId, apMapSystem.systemId))
    .where(onMapSince(mapId, LATEST_KILL_WINDOW_MS))
    .orderBy(apMapSystem.systemId, desc(universeKillmail.killmailTime));
  return rows.map(toKill);
}
