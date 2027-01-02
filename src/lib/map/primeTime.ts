import 'server-only';
import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapSystem, universeActivityGrid, universeSystem } from '@/db/schema';
import { ACTIVITY_GRID_HOURS } from '@/lib/map/activityGrid';
import { hasEnoughKills } from '@/lib/map/primeTimeHeat';
import { structuresForSystems } from '@/lib/structures/read';
import type { ActivityGrid, MapSystemActivity } from '@/types';

/** Grids by entity id. A null grid means zKillboard has none, no entry that it was not asked yet. */
type StoredGrids = Map<number, ActivityGrid | null>;

/** Corporation names by id. */
type Owners = Map<number, string>;

/**
 * The structure owners of each system that this viewer may know of. Every owner
 * in an answer comes from here, which keeps intel out of reach of viewers outside
 * its scope.
 */
async function readableOwners(
  mapId: bigint,
  systemIds: number[],
  viewerCharacterId: bigint,
): Promise<Map<number, Owners>> {
  const structures = await structuresForSystems(mapId, systemIds, viewerCharacterId);
  const owners = new Map<number, Owners>();
  for (const { systemId, ownerCorporationId, ownerName } of Object.values(structures).flat()) {
    if (ownerCorporationId === null || ownerName === null) continue;
    const ofSystem = owners.get(systemId) ?? new Map<number, string>();
    owners.set(systemId, ofSystem.set(ownerCorporationId, ownerName));
  }
  return owners;
}

async function storedGrids(
  systemIds: number[],
  corporationIds: number[],
): Promise<{ system: StoredGrids; corporation: StoredGrids }> {
  const rows = await db
    .select({
      entityType: universeActivityGrid.entityType,
      entityId: universeActivityGrid.entityId,
      hours: universeActivityGrid.hours,
    })
    .from(universeActivityGrid)
    .where(
      or(
        and(
          eq(universeActivityGrid.entityType, 'system'),
          inArray(universeActivityGrid.entityId, systemIds.map(BigInt)),
        ),
        and(
          eq(universeActivityGrid.entityType, 'corporation'),
          inArray(universeActivityGrid.entityId, corporationIds.map(BigInt)),
        ),
      ),
    );
  const grids = { system: new Map() as StoredGrids, corporation: new Map() as StoredGrids };
  for (const row of rows) grids[row.entityType].set(Number(row.entityId), row.hours);
  return grids;
}

function activityOf(
  systemId: number,
  owners: Owners,
  grids: { system: StoredGrids; corporation: StoredGrids },
): MapSystemActivity {
  const sum: ActivityGrid = new Array<number>(ACTIVITY_GRID_HOURS).fill(0);
  const corporations: string[] = [];
  for (const [id, name] of owners) {
    const grid = grids.corporation.get(id);
    if (!grid?.some((kills) => kills > 0)) continue;
    grid.forEach((kills, i) => (sum[i]! += kills));
    corporations.push(name);
  }
  if (hasEnoughKills(sum)) {
    return { systemId, status: 'ready', grid: sum, corporations: corporations.sort() };
  }

  const own = grids.system.get(systemId);
  if (own && hasEnoughKills(own)) {
    return { systemId, status: 'ready', grid: own, corporations: [] };
  }
  const waiting = own === undefined || [...owners.keys()].some((id) => !grids.corporation.has(id));
  return { systemId, status: waiting ? 'notFetched' : 'tooFewKills' };
}

/**
 * The usual week of each visible system on the map, as this viewer may see it:
 * in J-space that of the corporations owning structures there, elsewhere and
 * failing that the system's own. Reads stored grids only; the job
 * `activity-grid-refresh` fetches them.
 */
export async function primeTimeOnMap(
  mapId: bigint,
  viewerCharacterId: bigint,
): Promise<MapSystemActivity[]> {
  const systems = await db
    .select({ systemId: apMapSystem.systemId, security: universeSystem.security })
    .from(apMapSystem)
    .innerJoin(universeSystem, eq(universeSystem.id, apMapSystem.systemId))
    .where(and(eq(apMapSystem.mapId, mapId), eq(apMapSystem.visible, true)));
  const wormholes = systems.filter((s) => s.security?.startsWith('C')).map((s) => s.systemId);

  const owners = await readableOwners(mapId, wormholes, viewerCharacterId);
  const grids = await storedGrids(
    systems.map((s) => s.systemId),
    [...new Set([...owners.values()].flatMap((ofSystem) => [...ofSystem.keys()]))],
  );
  return systems.map(({ systemId }) =>
    activityOf(systemId, owners.get(systemId) ?? new Map(), grids),
  );
}
