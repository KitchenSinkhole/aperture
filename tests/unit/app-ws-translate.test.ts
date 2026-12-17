import { describe, expect, it } from 'vitest';
import { translateBusMessageForApp } from '@/lib/userApi/appWsTranslate';
import type { UserApiTokenRecord } from '@/types';

function record(scopes: UserApiTokenRecord['token']['scopes']): UserApiTokenRecord {
  return {
    token: {
      id: 1n,
      mapId: 9n,
      userId: 1,
      label: 't',
      prefix: 'ab',
      scopes,
      expiresAt: null,
      revokedAt: null,
      revokedReason: null,
      suspendedUntil: null,
      client: 'test',
    },
    map: {
      id: 9n,
      name: 'M',
      deletedAt: null,
      apiEnabled: true,
      apiScopes: scopes,
      apiSync: null,
    },
    account: {
      userId: 1,
      mainCharacterId: 1n,
      mainCharacterName: 'Pilot',
      apiBlockedAt: null,
      apiBlockedUntil: null,
      apiBlockReason: null,
    },
    access: {
      mainCanView: true,
      mainLoginAllowed: true,
      blackout: { active: false, cleared: true, userId: 1 },
    },
  };
}

describe('app WebSocket translation', () => {
  it('drops map events when the token lacks map scope', () => {
    const frame = translateBusMessageForApp(
      {
        task: 'mapUpdate',
        mapId: 9,
        load: {
          mapId: 9,
          kind: 'system.added',
          data: { kind: 'system.added', eventId: 1, id: '1', systemId: 1, name: 'Jita' } as never,
        },
      },
      record(['pilots']),
    );
    expect(frame).toBeNull();
  });

  it('forwards killmail notifications with eventId when kills scope is granted', () => {
    const frame = translateBusMessageForApp(
      {
        task: 'systemNotification',
        mapId: 9,
        load: {
          kind: 'killmail',
          eventId: 42,
          mapId: 9,
          systemId: 30000142,
          killmail: {
            killmailId: 99,
            shipTypeId: null,
            totalValue: null,
            href: 'https://example.com/k/99',
          },
        },
      },
      record(['kills', 'map']),
    );
    expect(frame).toMatchObject({
      type: 'event',
      resource: 'kills',
      eventId: 42,
      kind: 'killmail',
    });
  });

  it('drops connection mass log under Blackout', () => {
    const r = record(['mass_log', 'map']);
    r.access!.blackout = { active: true, cleared: false, userId: 1 };
    const frame = translateBusMessageForApp(
      {
        task: 'connectionMassLog',
        mapId: 9,
        load: {
          mapId: 9,
          connectionId: '1',
          logId: '2',
          characterId: 1,
          shipTypeId: null,
          mass: 1,
          cumulativeMass: 1,
          jumpedAt: '2026-01-01T00:00:00.000Z',
          eventId: 7,
        },
      },
      r,
    );
    expect(frame).toBeNull();
  });
});