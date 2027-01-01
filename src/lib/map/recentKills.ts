import 'server-only';
import { and, desc, eq, gte, isNotNull, lte, sql, sum } from 'drizzle-orm';
import { db } from '@/db/client';
import { apCharacter, apMapSystem, universeKillmail } from '@/db/schema';
import { findGangs, GANG_WINDOW_MS } from '@/lib/map/gangs';
import {
  ISK_HEAT_WINDOW_MS,
  KILL_HEAT_PEAK,
  KILL_HEAT_WINDOW_MS,
  LATEST_KILL_WINDOW_MS,
} from '@/lib/map/killHeat';
import type { MapGang, MapSystemIskDestroyed, RecentMapKill } from '@/types';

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

/**
 * ISK destroyed in each of the map's visible systems over the last 24 hours, from
 * cached kills with a known value; systems with no such kill are absent.
 */
export async function iskDestroyedOnMap(mapId: bigint): Promise<MapSystemIskDestroyed[]> {
  return db
    .select({
      systemId: apMapSystem.systemId,
      iskDestroyed: sum(universeKillmail.totalValue).mapWith(Number),
    })
    .from(apMapSystem)
    .innerJoin(universeKillmail, eq(universeKillmail.solarSystemId, apMapSystem.systemId))
    .where(and(onMapSince(mapId, ISK_HEAT_WINDOW_MS), isNotNull(universeKillmail.totalValue)))
    .groupBy(apMapSystem.systemId);
}

/**
 * The gangs that killed in the map's visible systems within the last two hours,
 * without those flying with the viewing character's corporation or alliance.
 */
export async function gangsOnMap(mapId: bigint, viewerCharacterId: bigint): Promise<MapGang[]> {
  const [[viewer], kills] = await Promise.all([
    db
      .select({ corporationId: apCharacter.corporationId, allianceId: apCharacter.allianceId })
      .from(apCharacter)
      .where(eq(apCharacter.id, viewerCharacterId)),
    db
      .select({
        systemId: apMapSystem.systemId,
        killedAt: universeKillmail.killmailTime,
        attackers: sql<unknown>`${universeKillmail.body} -> 'attackers'`,
      })
      .from(apMapSystem)
      .innerJoin(universeKillmail, eq(universeKillmail.solarSystemId, apMapSystem.systemId))
      .where(onMapSince(mapId, GANG_WINDOW_MS)),
  ]);
  const toId = (id: bigint | null | undefined) => (id == null ? null : Number(id));
  return findGangs(kills, {
    corporationId: toId(viewer?.corporationId),
    allianceId: toId(viewer?.allianceId),
  });
}
