import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapSystem, universeActivityGrid } from '@/db/schema';
import { hasEnoughKills } from '@/lib/map/primeTimeHeat';
import type { MapSystemActivity } from '@/types';

/**
 * The usual week of each visible system on the map. Reads stored grids only; the job `activity-grid-refresh` fetches them.
 */
export async function primeTimeOnMap(mapId: bigint): Promise<MapSystemActivity[]> {
  const rows = await db
    .select({
      systemId: apMapSystem.systemId,
      fetchedAt: universeActivityGrid.fetchedAt,
      grid: universeActivityGrid.hours,
    })
    .from(apMapSystem)
    .leftJoin(universeActivityGrid, eq(universeActivityGrid.systemId, apMapSystem.systemId))
    .where(and(eq(apMapSystem.mapId, mapId), eq(apMapSystem.visible, true)));
  return rows.map(({ systemId, fetchedAt, grid }) => {
    if (fetchedAt === null) return { systemId, status: 'notFetched' };
    if (grid === null || !hasEnoughKills(grid)) return { systemId, status: 'tooFewKills' };
    return { systemId, status: 'ready', grid };
  });
}
