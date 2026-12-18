import { describe, expect, it } from 'vitest';
import { translateBusMessageForApp, type AppWsClientContext } from '@/lib/userApi/appWsTranslate';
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

function ctx(rec: UserApiTokenRecord): AppWsClientContext {
  return {
    record: rec,
    standingReady: true,
    ownCharacterIds: new Set([Number(rec.account.mainCharacterId)]),
    intelTenantAdmitted: true,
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
      ctx(record(['pilots'])),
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
      ctx(record(['kills', 'map'])),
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
      ctx(r),
    );
    expect(frame).toBeNull();
  });

  it('drops structureIntel for non-tenant mains', () => {
    const frame = translateBusMessageForApp(
      {
        task: 'structureIntel',
        mapId: 9,
        load: {
          eventId: 1,
          kind: 'create',
          structureId: '5',
          systemId: 30000142,
          data: { id: '5', name: 'Fort' },
        },
      },
      { ...ctx(record(['structures'])), intelTenantAdmitted: false },
    );
    expect(frame).toBeNull();
  });

  it('narrows characterLogout under Blackout to ownCharacterIds', () => {
    const r = record(['pilots']);
    r.access!.blackout = { active: true, cleared: false, userId: 1 };
    const frame = translateBusMessageForApp(
      {
        task: 'characterLogout',
        mapId: 9,
        load: { eventId: 2, characterIds: [1, 100] },
      },
      ctx(r),
    );
    expect(frame).toMatchObject({
      type: 'event',
      kind: 'characterLogout',
      data: { characterIds: ['1'] },
    });
  });

  it('strips intelNotes from map events without notes scope', () => {
    const r = record(['map']);
    const frame = translateBusMessageForApp(
      {
        task: 'mapUpdate',
        mapId: 9,
        load: {
          mapId: 9,
          kind: 'system.updated',
          data: {
            kind: 'system.updated',
            eventId: 3,
            id: '1',
            intelNotes: 'secret',
            alias: 'J-123',
          } as never,
        },
      },
      ctx(r),
    );
    expect(frame).toMatchObject({ type: 'event', resource: 'map' });
    expect((frame as { data: Record<string, unknown> }).data.intelNotes).toBeUndefined();
  });

  it('forwards api.sync_changed as resync', () => {
    expect(
      translateBusMessageForApp(
        {
          task: 'mapUpdate',
          mapId: 9,
          load: {
            mapId: 9,
            kind: 'api.sync_changed',
            data: { kind: 'api.sync_changed', eventId: 4, changed: ['map'] },
          },
        },
        ctx(record(['map'])),
      ),
    ).toEqual({ type: 'resync', resources: ['sync'] });
  });
});