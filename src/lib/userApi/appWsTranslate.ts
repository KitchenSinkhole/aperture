import { isBlackedOut, isPilotHidden } from '@/lib/auth/blackout';
import { effectiveUserApiScopes } from '@/lib/userApi/authorize';
import type { ApiScope, UserApiTokenRecord } from '@/types';
import type { MapEventPayload } from '@/lib/realtime/protocol';
import type { ServerToClientMessage } from '@/lib/realtime/protocol';

export type AppWsOutbound =
  | {
      type: 'event';
      mapId: string;
      resource: string;
      eventId: number | string;
      kind: string;
      data: unknown;
    }
  | { type: 'resync'; resources: string[] }
  | { type: 'connected'; mapId: string; build: string };

export type AppWsClientContext = {
  record: UserApiTokenRecord;
  /** false until auth standing is refreshed — fail closed for filtered tasks. */
  standingReady: boolean;
  /** null while standing is unresolved — fail closed for filtered tasks. */
  ownCharacterIds: ReadonlySet<number> | null;
  /** null while unknown (fail closed); false when `requireIntelTenant` refuses. */
  intelTenantAdmitted: boolean | null;
};

const MAP_KINDS = new Set([
  'system.added',
  'system.updated',
  'system.removed',
  'connection.create',
  'connection.update',
  'connection.delete',
  'map.update',
]);

const SIGNATURE_KINDS = new Set(['signature.create', 'signature.update', 'signature.delete']);

const NOTE_KINDS = new Set(['note.created', 'note.updated', 'note.deleted']);

function hasScope(scopes: ApiScope[], need: ApiScope): boolean {
  return scopes.includes(need);
}

function resourceForMapEvent(kind: string): { resource: string; scope: ApiScope } | null {
  if (MAP_KINDS.has(kind)) {
    if (kind === 'system.updated') return { resource: 'map', scope: 'map' };
    return { resource: 'map', scope: 'map' };
  }
  if (SIGNATURE_KINDS.has(kind)) return { resource: 'signatures', scope: 'signatures' };
  if (NOTE_KINDS.has(kind)) return { resource: 'notes', scope: 'notes' };
  return null;
}

function redactMapScopedPayload(
  kind: string,
  data: unknown,
  effective: ApiScope[],
): unknown {
  if (hasScope(effective, 'notes')) return data;
  if (!kind.startsWith('system.') || typeof data !== 'object' || data === null) return data;
  const copy = { ...(data as Record<string, unknown>) };
  delete copy.intelNotes;
  return copy;
}

/** Maps one bus message to an app socket frame, or null when the token must not see it. */
export function translateBusMessageForApp(
  message: ServerToClientMessage,
  ctx: AppWsClientContext,
): AppWsOutbound | null {
  const { record } = ctx;
  const effective = effectiveUserApiScopes(record);
  const viewer = record.access?.blackout ?? {
    active: true,
    cleared: false,
    userId: record.account.userId,
  };

  if (message.task === 'mapUpdate') {
    const payload = message.load.data as MapEventPayload | undefined;
    const kind = message.load.kind ?? payload?.kind;
    if (!kind || !payload) return null;
    if (kind === 'api.sync_changed') {
      return { type: 'resync', resources: ['sync'] };
    }
    const mapping = resourceForMapEvent(kind);
    if (!mapping || !hasScope(effective, mapping.scope)) return null;
    const eventId = 'eventId' in payload ? Number(payload.eventId) : 0;
    const removal =
      kind.endsWith('.removed') || kind.endsWith('.delete') || kind.endsWith('.deleted');
    const rawData = removal ? { id: extractRemovalId(kind, payload) } : payload;
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: mapping.resource,
      eventId,
      kind,
      data: redactMapScopedPayload(kind, rawData, effective),
    };
  }

  if (message.task === 'characterUpdate') {
    if (!ctx.standingReady) return null;
    if (!hasScope(effective, 'pilots')) return null;
    if (isBlackedOut(viewer) && isPilotHidden(viewer, message.load.userId)) return null;
    const eventId = message.load.eventId ?? message.load.characterId;
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: 'pilots',
      eventId,
      kind: 'characterUpdate',
      data: {
        characterId: String(message.load.characterId),
        characterName: message.load.characterName,
        mainCharacterId:
          message.load.mainCharacterId === null ? null : String(message.load.mainCharacterId),
        mainCharacterName: message.load.mainCharacterName,
        online: message.load.online,
        systemId: message.load.systemId,
        shipTypeId: message.load.shipTypeId,
        shipTypeName: message.load.shipTypeName,
        shipClass: message.load.shipClass,
        shipName: message.load.shipName,
        locationAt: message.load.locationAt,
      },
    };
  }

  if (message.task === 'characterLogout') {
    if (!ctx.standingReady) return null;
    if (!hasScope(effective, 'pilots')) return null;
    if (isBlackedOut(viewer)) {
      if (ctx.ownCharacterIds === null) return null;
      const characterIds = message.load.characterIds.filter((id) => ctx.ownCharacterIds!.has(id));
      if (characterIds.length === 0) return null;
      const eventId = message.load.eventId ?? characterIds[0] ?? 0;
      return {
        type: 'event',
        mapId: record.map.id.toString(),
        resource: 'pilots',
        eventId,
        kind: 'characterLogout',
        data: { characterIds: characterIds.map(String) },
      };
    }
    const eventId = message.load.eventId ?? message.load.characterIds[0] ?? 0;
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: 'pilots',
      eventId,
      kind: 'characterLogout',
      data: { characterIds: message.load.characterIds.map(String) },
    };
  }

  if (message.task === 'connectionMassLog') {
    if (!hasScope(effective, 'mass_log')) return null;
    if (isBlackedOut(viewer)) return null;
    const eventId = message.load.eventId ?? message.load.logId;
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: 'mass_log',
      eventId,
      kind: 'connectionMassLog',
      data: message.load,
    };
  }

  if (message.task === 'systemNotification') {
    if (message.load.kind !== 'killmail' || !hasScope(effective, 'kills')) return null;
    const eventId = message.load.eventId ?? message.load.killmail.killmailId;
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: 'kills',
      eventId,
      kind: 'killmail',
      data: message.load.killmail,
    };
  }

  if (message.task === 'structureIntel') {
    if (!hasScope(effective, 'structures')) return null;
    if (ctx.intelTenantAdmitted !== true) return null;
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: 'structures',
      eventId: message.load.eventId,
      kind: message.load.kind,
      data:
        message.load.kind === 'delete'
          ? { id: message.load.structureId }
          : message.load.data ?? { id: message.load.structureId },
    };
  }

  return null;
}

function extractRemovalId(kind: string, payload: MapEventPayload): string | null {
  if ('id' in payload && typeof payload.id === 'string') return payload.id;
  if (kind === 'connection.delete' && 'connectionId' in payload) return String(payload.connectionId);
  if (kind.startsWith('signature.') && 'signatureId' in payload) return String(payload.signatureId);
  if (kind.startsWith('note.') && 'noteId' in payload) return String(payload.noteId);
  return null;
}