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

/** Maps one bus message to an app socket frame, or null when the token must not see it. */
export function translateBusMessageForApp(
  message: ServerToClientMessage,
  record: UserApiTokenRecord,
): AppWsOutbound | null {
  const effective = effectiveUserApiScopes(record);
  const viewer =
    record.access?.blackout ?? { active: false, cleared: true, userId: record.account.userId };

  if (message.task === 'mapUpdate') {
    const payload = message.load.data as MapEventPayload | undefined;
    const kind = message.load.kind ?? payload?.kind;
    if (!kind || !payload) return null;
    const mapping = resourceForMapEvent(kind);
    if (!mapping || !hasScope(effective, mapping.scope)) return null;
    const eventId = 'eventId' in payload ? Number(payload.eventId) : 0;
    const removal =
      kind.endsWith('.removed') || kind.endsWith('.delete') || kind.endsWith('.deleted');
    return {
      type: 'event',
      mapId: record.map.id.toString(),
      resource: mapping.resource,
      eventId,
      kind,
      data: removal ? { id: extractRemovalId(kind, payload) } : payload,
    };
  }

  if (message.task === 'characterUpdate') {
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
    if (!hasScope(effective, 'pilots')) return null;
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