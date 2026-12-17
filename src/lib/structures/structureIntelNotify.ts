import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMap, apMapSystem } from '@/db/schema';
import { apertureConfig } from '../../../aperture.config';
import { nextTransientEventId } from '@/lib/realtime/transientEventSeq';
import type { IntelScopeOwner } from '@/lib/structures/guard';
import { withTypeName } from '@/lib/structures/read';
import type { ApStructure } from '@/types';

function mapAdmitsStructure(
  map: {
    type: 'private' | 'corp' | 'alliance';
    ownerCharacterId: bigint | null;
    ownerCorporationId: bigint | null;
    ownerAllianceId: bigint | null;
  },
  scope: IntelScopeOwner,
): boolean {
  if (scope.scope === 'private') {
    return map.type === 'private' && map.ownerCharacterId === scope.scopeCharacterId;
  }
  if (scope.scope === 'corp') {
    return map.type === 'corp' && map.ownerCorporationId === scope.scopeCorporationId;
  }
  return map.type === 'alliance' && map.ownerAllianceId === scope.scopeAllianceId;
}

async function mapIdsForStructure(scope: IntelScopeOwner, systemId: number): Promise<bigint[]> {
  const rows = await db
    .select({
      mapId: apMapSystem.mapId,
      type: apMap.type,
      ownerCharacterId: apMap.ownerCharacterId,
      ownerCorporationId: apMap.ownerCorporationId,
      ownerAllianceId: apMap.ownerAllianceId,
    })
    .from(apMapSystem)
    .innerJoin(apMap, eq(apMap.id, apMapSystem.mapId))
    .where(
      and(
        eq(apMapSystem.systemId, systemId),
        eq(apMapSystem.visible, true),
        sql`${apMap.deletedAt} IS NULL`,
      ),
    );
  return rows.filter((row) => mapAdmitsStructure(row, scope)).map((r) => r.mapId);
}

export async function notifyStructureIntelChange(args: {
  kind: 'create' | 'update' | 'delete';
  structure: ApStructure | null;
  structureId: bigint;
  systemId: number;
  scope: IntelScopeOwner;
}): Promise<void> {
  const eventId = await nextTransientEventId();
  const mapIds = await mapIdsForStructure(args.scope, args.systemId);
  const data =
    args.kind === 'delete' || args.structure === null
      ? undefined
      : await withTypeName(args.structure);
  const load = {
    eventId,
    kind: args.kind,
    structureId: args.structureId.toString(),
    systemId: args.systemId,
    ...(data ? { data } : {}),
  };
  const envelope = JSON.stringify({ task: 'structureIntel', load });
  for (const mapId of mapIds) {
    const channel = `${apertureConfig.MAP_EVENT_NOTIFY_CHANNEL_PREFIX}${mapId.toString()}`;
    await db.execute(sql`SELECT pg_notify(${channel}, ${envelope})`);
  }
}