import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  auditSearchText,
  auditSystemIds,
  auditTargetText,
  describeAuditEvent,
  type AuditNames,
} from '@/lib/map/auditDescribe';
import {
  mapEventPayloadSchema,
  type MapEventKind,
  type MapEventPayload,
} from '@/lib/realtime/protocol';
import type { AuditDescriptor, AuditPrev } from '@/types';

const HOME = '10';
const CHAIN = '11';
const OTHER = '12';

const names: AuditNames = {
  systems: new Map([
    [HOME, { name: 'J160318', security: null }],
    [CHAIN, { name: 'J235410', security: null }],
    [OTHER, { name: 'Hek', security: null }],
  ]),
};

const OCCURRED_AT = new Date('2026-12-31T19:15:36.951Z');

type EventOf<K extends MapEventKind> = Extract<MapEventPayload, { kind: K }>;

const connectionBody = {
  id: '7',
  source: HOME,
  target: CHAIN,
  scope: 'wh',
  massStatus: 'fresh',
  jumpMassClass: null,
  eolStage: 'none',
  preserveMass: false,
  isRolling: false,
  isStatic: false,
  sourceBubbled: false,
  targetBubbled: false,
  eolAt: null,
  createdAt: '2026-12-30T20:52:14.000Z',
  eolSource: null,
} as const;

const signatureBody = {
  id: '5',
  mapSystemId: HOME,
  mapConnectionId: null,
  sigId: 'HJK-331',
  groupKey: 'data',
  classKind: 'signature',
  activityOverride: null,
  typeId: null,
  eolStage: 'none',
  wormholeCode: null,
  name: 'Unsecured Frontier Database',
  description: null,
  expiresAt: '2027-01-02T10:00:00.000Z',
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
} as const;

const noteEditor = {
  lastEditedByCharacterId: 90,
  lastEditedByName: 'Ket Amaro',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

/** One representative event per kind. A kind missing here fails `pnpm typecheck`. */
const EVENTS: { [K in MapEventKind]: EventOf<K> } = {
  'system.added': {
    kind: 'system.added',
    eventId: 1,
    id: HOME,
    systemId: 31000001,
    name: 'J160318',
    alias: null,
    tag: null,
    intelNotes: null,
    status: 'unknown',
    security: 'C5',
    trueSec: -1,
    effect: null,
    regionName: 'E-R00024',
    constellationName: 'E-C00300',
    statics: [],
    staticTypeIds: [],
    tradeHub: null,
    locked: false,
    lockedByCharacterId: null,
    lockedByName: null,
    rallyAt: null,
    positionX: 0,
    positionY: 0,
  },
  'system.removed': { kind: 'system.removed', eventId: 1, id: HOME },
  'system.updated': { kind: 'system.updated', eventId: 1, id: HOME, status: 'occupied', tag: 'D' },
  'connection.create': { kind: 'connection.create', eventId: 1, ...connectionBody },
  'connection.update': {
    kind: 'connection.update',
    eventId: 1,
    id: '7',
    source: HOME,
    target: CHAIN,
    massStatus: 'critical',
    isRolling: true,
  },
  'connection.delete': {
    kind: 'connection.delete',
    eventId: 1,
    id: '7',
    source: HOME,
    target: CHAIN,
    cause: 'rolled',
    bornAt: '2026-12-30T20:52:14.201Z',
    lastAliveAt: '2026-12-31T19:14:55.000Z',
    scope: 'wh',
    massStatus: 'critical',
    isRolling: true,
    isStatic: true,
    eolStage: 'eol',
    eolAt: '2026-12-31T16:52:14.000Z',
    eolSource: 'auto',
    wasDormant: false,
    wormholeCode: 'H296',
  },
  'signature.create': { kind: 'signature.create', eventId: 1, ...signatureBody },
  'signature.update': {
    kind: 'signature.update',
    eventId: 1,
    id: '5',
    mapSystemId: HOME,
    sigId: 'HJK-331',
    typeId: 30715,
    wormholeCode: 'H296',
    mapConnectionId: '7',
    leadsToMapSystemId: CHAIN,
  },
  'signature.delete': {
    kind: 'signature.delete',
    eventId: 1,
    id: '5',
    mapSystemId: HOME,
    sigId: 'HJK-331',
  },
  'note.created': {
    kind: 'note.created',
    eventId: 1,
    id: '3',
    title: 'Scout rota',
    content: null,
    severity: 'yellow',
    locked: false,
    positionX: 0,
    positionY: 0,
    createdByCharacterId: 90,
    createdByName: 'Ket Amaro',
    createdAt: '2026-12-31T10:00:00.000Z',
    ...noteEditor,
  },
  'note.updated': {
    kind: 'note.updated',
    eventId: 1,
    id: '3',
    title: 'Scout rota',
    severity: 'red',
    ...noteEditor,
  },
  'note.deleted': { kind: 'note.deleted', eventId: 1, id: '3', title: 'Scout rota' },
  'map.create': {
    kind: 'map.create',
    eventId: 1,
    id: '1',
    name: 'Home chain',
    scope: 'wh',
    type: 'corp',
  },
  'map.update': {
    kind: 'map.update',
    eventId: 1,
    id: '1',
    name: 'New chain',
    trackAbyssalJumps: true,
  },
  'map.delete': {
    kind: 'map.delete',
    eventId: 1,
    id: '1',
    deletedAt: '2026-12-31T10:00:00.000Z',
  },
  'map.restore': { kind: 'map.restore', eventId: 1, id: '1' },
  'map.purge': { kind: 'map.purge', eventId: 1, id: '1' },
  'access.granted': {
    kind: 'access.granted',
    eventId: 1,
    roleId: '4',
    roleName: 'Scout Lead',
    capability: 'audit_view',
  },
  'access.revoked': {
    kind: 'access.revoked',
    eventId: 1,
    roleId: '4',
    roleName: 'Scout Lead',
    capability: 'webhooks_manage',
  },
  'share.created': {
    kind: 'share.created',
    eventId: 1,
    shareId: '2',
    label: 'Allies view',
    presenceMode: 'none',
    showSignatures: true,
    showConnectionSigIds: false,
    showBubbles: false,
    expiresAt: '2027-01-07T00:00:00.000Z',
  },
  'share.revoked': { kind: 'share.revoked', eventId: 1, shareId: '2', label: 'Allies view' },
  'api.enabled': { kind: 'api.enabled', eventId: 1, scopes: ['map', 'pilots'] },
  'api.disabled': { kind: 'api.disabled', eventId: 1 },
  'api.scopes_changed': {
    kind: 'api.scopes_changed',
    eventId: 1,
    added: ['kills'],
    removed: ['pilots'],
  },
  'api.token_created': {
    kind: 'api.token_created',
    eventId: 1,
    tokenId: '8',
    label: 'Fleet bot',
    scopes: ['map'],
    expiresAt: null,
  },
  'api.token_revoked': {
    kind: 'api.token_revoked',
    eventId: 1,
    tokenId: '8',
    label: 'Fleet bot',
    reason: 'abuse',
  },
  'api.token_suspended': {
    kind: 'api.token_suspended',
    eventId: 1,
    tokenId: '8',
    label: 'Fleet bot',
    until: '2026-11-21T14:30:00.000Z',
    strike: 2,
  },
};

/** `[subjectType, subjectId, action, "verb noun", targets, note]` per kind. */
const EXPECTED: Record<
  MapEventKind,
  [AuditDescriptor['subjectType'], string | null, AuditDescriptor['action'], string, string[], string | null]
> = {
  'system.added': ['system', HOME, 'added', 'Added system', ['J160318'], null],
  'system.removed': ['system', HOME, 'removed', 'Removed system', ['J160318'], null],
  'system.updated': ['system', HOME, 'changed', 'Changed system', ['J160318'], null],
  'connection.create': ['connection', '7', 'added', 'Added connection', ['J160318', 'J235410'], null],
  'connection.update': [
    'connection', '7', 'changed', 'Changed connection', ['J160318', 'J235410'], null,
  ],
  'connection.delete': [
    'connection', '7', 'removed', 'Removed connection', ['J160318', 'J235410'],
    'rolled · lived 22h 23m · mass critical · EOL ~4h, estimated · hole type H296',
  ],
  'signature.create': [
    'signature', '5', 'added', 'Added signature', ['HJK-331', 'J160318'],
    'data site · Unsecured Frontier Database',
  ],
  'signature.update': [
    'signature', '5', 'changed', 'Changed signature', ['HJK-331', 'J160318'], null,
  ],
  'signature.delete': [
    'signature', '5', 'removed', 'Removed signature', ['HJK-331', 'J160318'], null,
  ],
  'note.created': ['note', '3', 'added', 'Added note', ['Scout rota'], 'yellow'],
  'note.updated': ['note', '3', 'changed', 'Changed note', ['Scout rota'], null],
  'note.deleted': ['note', '3', 'removed', 'Removed note', ['Scout rota'], null],
  'map.create': ['map', null, 'added', 'Created map', ['Home chain'], null],
  'map.update': ['map', null, 'changed', 'Changed map', [], null],
  'map.delete': ['map', null, 'removed', 'Deleted map', [], '30-day grace'],
  'map.restore': ['map', null, 'changed', 'Restored map', [], null],
  'map.purge': ['map', null, 'removed', 'Purged map', [], 'permanently'],
  'access.granted': ['access', null, 'added', 'Granted audit-log access', ['Scout Lead'], null],
  'access.revoked': ['access', null, 'removed', 'Revoked webhook management', ['Scout Lead'], null],
  'share.created': [
    'access', null, 'added', 'Published share link', ['Allies view'],
    'pilots hidden · signatures shown · expires 2027-01-07',
  ],
  'share.revoked': ['access', null, 'removed', 'Revoked share link', ['Allies view'], null],
  'api.enabled': ['access', null, 'added', 'Enabled user API', [], 'scopes map, pilots'],
  'api.disabled': ['access', null, 'removed', 'Disabled user API', [], null],
  'api.scopes_changed': [
    'access', null, 'changed', 'Changed user API scopes', [], 'added kills · removed pilots',
  ],
  'api.token_created': [
    'access', null, 'added', 'Created API token', ['Fleet bot'], 'scopes map · no expiry',
  ],
  'api.token_revoked': [
    'access', null, 'removed', 'Revoked API token', ['Fleet bot'], 'after repeated rate-limit abuse',
  ],
  'api.token_suspended': [
    'access', null, 'changed', 'Suspended API token', ['Fleet bot'],
    'rate-limit abuse · strike 2 · until 2026-11-21 14:30 EVE',
  ],
};

function render(payload: MapEventPayload, prev?: AuditPrev, using = names): AuditDescriptor {
  const d = describeAuditEvent({ payload, occurredAt: OCCURRED_AT, prev, names: using });
  if (!d) throw new Error(`no descriptor for ${payload.kind}`);
  expectFullySearchable(d);
  return d;
}

/** Every string a descriptor renders is findable in its search text. */
function expectFullySearchable(d: AuditDescriptor): void {
  const text = auditSearchText(d);
  const rendered = [
    d.verb,
    d.noun,
    ...d.targets.map((t) => t.label),
    ...d.changes.flatMap((c) => [c.label, c.from, c.to]),
    d.note,
  ];
  for (const part of rendered) if (part !== null) expect(text).toContain(part.toLowerCase());
}

/** `[key, label, from, to]` per change. */
function changesOf(payload: MapEventPayload, prev?: AuditPrev) {
  return render(payload, prev).changes.map((c) => [c.key, c.label, c.from, c.to]);
}

const systemUpdate = (patch: Partial<EventOf<'system.updated'>>): MapEventPayload => ({
  kind: 'system.updated',
  eventId: 1,
  id: HOME,
  ...patch,
});
const connectionUpdate = (patch: Partial<EventOf<'connection.update'>>): MapEventPayload => ({
  kind: 'connection.update',
  eventId: 1,
  id: '7',
  source: HOME,
  target: CHAIN,
  ...patch,
});
const signatureUpdate = (patch: Partial<EventOf<'signature.update'>>): MapEventPayload => ({
  kind: 'signature.update',
  eventId: 1,
  id: '5',
  mapSystemId: HOME,
  sigId: 'HJK-331',
  ...patch,
});
const noteUpdate = (patch: Partial<EventOf<'note.updated'>>): MapEventPayload => ({
  kind: 'note.updated',
  eventId: 1,
  id: '3',
  title: 'Scout rota',
  ...noteEditor,
  ...patch,
});

describe('describeAuditEvent, every kind', () => {
  it.each(Object.keys(EVENTS) as MapEventKind[])('%s', (kind) => {
    const payload = mapEventPayloadSchema.parse(EVENTS[kind]);
    const d = render(payload);
    expect([
      d.subjectType,
      d.subjectId,
      d.action,
      `${d.verb} ${d.noun}`,
      d.targets.map((t) => t.label),
      d.note,
    ]).toEqual(EXPECTED[kind]);
  });

  it('treats a map.delete without a deletion time as a restore', () => {
    const d = render({ kind: 'map.delete', eventId: 1, id: '1', deletedAt: null });
    expect([d.action, d.verb, d.note]).toEqual(['changed', 'Restored', null]);
  });
});

describe('system classes and tags', () => {
  const placed: AuditNames['systems'] = new Map([
    [HOME, { name: 'J160318', security: 'C6' }],
    [CHAIN, { name: 'J235410', security: 'C3' }],
    [OTHER, { name: 'Hek', security: 'L' }],
  ]);
  const describeWith = (
    payload: MapEventPayload,
    tagScheme: AuditNames['tagScheme'],
    tags?: Record<string, string>,
    prev?: AuditPrev,
  ) =>
    describeAuditEvent({
      payload,
      occurredAt: OCCURRED_AT,
      prev,
      tags,
      names: { systems: placed, tagScheme },
    })!;
  const mass = connectionUpdate({ massStatus: 'critical' });

  it('puts the class before the tag on an ABC map only', () => {
    const codes = (scheme: AuditNames['tagScheme'], tags?: Record<string, string>) =>
      describeWith(mass, scheme, tags).targets.map(({ code }) => code);
    const tags = { [HOME]: 'A', [CHAIN]: '1121' };
    expect(codes('abc', tags)).toEqual(['C6A', 'C3 1121']);
    expect(codes('0121', tags)).toEqual(['A', '1121']);
    expect(codes('none', tags)).toEqual(['A', '1121']);
    expect(codes('abc', { [HOME]: 'Static' })).toEqual(['C6 Static', 'C3']);
    expect(codes('0121', {})).toEqual([undefined, undefined]);
  });

  it('gives every system its class, whatever the scheme', () => {
    for (const scheme of ['none', 'abc', '0121'] as const) {
      expect(describeWith(mass, scheme).targets.map(({ security }) => security)).toEqual([
        'C6',
        'C3',
      ]);
    }
  });

  it('shows both sides of a tag change as the map reads them', () => {
    const retag = systemUpdate({ tag: 'Static' });
    const after = { [HOME]: 'Static' };
    expect(describeWith(retag, 'abc', after, { tag: 'A' }).changes).toEqual([
      {
        key: 'tag',
        label: 'tag',
        from: 'C6A',
        to: 'C6 Static',
        fromSecurity: 'C6',
        toSecurity: 'C6',
      },
    ]);
    expect(describeWith(retag, '0121', after, { tag: null }).changes).toEqual([
      { key: 'tag', label: 'tag', from: '—', to: 'Static', toSecurity: 'C6' },
    ]);
    expect(describeWith(systemUpdate({ tag: null }), 'abc', {}, { tag: 'A' }).changes).toEqual([
      { key: 'tag', label: 'tag', from: 'C6A', to: '—', fromSecurity: 'C6' },
    ]);
  });

  it('names the systems a signature led to with their tags', () => {
    const relink = signatureUpdate({ mapConnectionId: '7', leadsToMapSystemId: CHAIN });
    const [change] = describeWith(relink, 'abc', { [CHAIN]: 'B', [OTHER]: 'X' }, {
      leads_to: OTHER,
    }).changes;
    expect(change).toMatchObject({
      from: 'Hek LX',
      to: 'J235410 C3B',
      fromSecurity: 'L',
      toSecurity: 'C3',
    });
  });

  it('finds a system by class and tag, and by the tag alone', () => {
    const text = auditSearchText(describeWith(mass, undefined, { [HOME]: 'A', [CHAIN]: '12' }));
    expect(text).toContain('j160318 c6a j235410 c312');
  });

  it('writes a target with its code', () => {
    expect(auditTargetText({ kind: 'system', label: 'J1', code: 'C6A' })).toBe('J1 C6A');
    expect(auditTargetText({ kind: 'title', label: 'Scout rota' })).toBe('Scout rota');
  });
});

describe('position-only updates', () => {
  it('yields no descriptor for a dragged system or note', () => {
    for (const payload of [
      systemUpdate({ positionX: 5, positionY: 6 }),
      noteUpdate({ positionX: 5, positionY: 6 }),
    ]) {
      expect(describeAuditEvent({ payload, occurredAt: OCCURRED_AT, names })).toBeNull();
    }
  });

  it('keeps an update that moves and edits', () => {
    expect(changesOf(systemUpdate({ positionX: 5, alias: 'Home' }))).toEqual([
      ['alias', 'alias', null, 'Home'],
    ]);
    expect(changesOf(noteUpdate({ positionX: 5, locked: true }))).toEqual([
      ['locked', 'locked', null, 'yes'],
    ]);
  });
});

describe('changes', () => {
  it('separates an unknown previous value from a known-empty one', () => {
    const update = systemUpdate({ tag: 'D' });
    expect(changesOf(update)).toEqual([['tag', 'tag', null, 'D']]);
    expect(changesOf(update, { tag: null })).toEqual([['tag', 'tag', '—', 'D']]);
    expect(changesOf(update, { tag: 'A' })).toEqual([['tag', 'tag', 'A', 'D']]);
    expect(changesOf(systemUpdate({ tag: null }), { tag: 'A' })).toEqual([['tag', 'tag', 'A', '—']]);
  });

  it('lists every changed system field', () => {
    expect(
      changesOf(
        systemUpdate({
          status: 'hostile',
          alias: 'Home',
          tag: 'D',
          intelNotes: 'Athanor\non planet 4',
          locked: true,
          rallyAt: '2026-12-31T10:00:00.000Z',
        }),
        { status: 'unknown', alias: null, tag: 'C', intel: null, locked: false, rally: null },
      ),
    ).toEqual([
      ['status', 'status', 'unknown', 'hostile'],
      ['alias', 'alias', '—', 'Home'],
      ['tag', 'tag', 'C', 'D'],
      ['intel', 'intel', '—', 'Athanor on planet 4'],
      ['locked', 'locked', 'no', 'yes'],
      ['rally', 'rally', 'off', 'on'],
    ]);
  });

  it('lists every changed connection field', () => {
    expect(
      changesOf(
        connectionUpdate({
          scope: 'jumpbridge',
          massStatus: 'reduced',
          jumpMassClass: 'l',
          eolStage: 'critical',
          isRolling: true,
          preserveMass: true,
          isStatic: true,
          sourceBubbled: true,
          targetBubbled: false,
        }),
        {
          scope: 'wh',
          mass: 'fresh',
          size: null,
          eol: 'eol',
          rolling: false,
          preserve_mass: false,
          static: false,
          bubble: { source: false, target: true },
        },
      ),
    ).toEqual([
      ['scope', 'scope', 'wormhole', 'jump bridge'],
      ['mass', 'mass', 'fresh', 'reduced'],
      ['size', 'max ship size', '—', 'large'],
      ['eol', 'EOL', '~4h', 'critical (~1h)'],
      ['rolling', 'rolling', 'off', 'on'],
      ['preserve_mass', 'preserve mass', 'off', 'on'],
      ['static', 'static', 'no', 'yes'],
      ['bubble', 'bubble at J160318', 'no', 'yes'],
      ['bubble', 'bubble at J235410', 'yes', 'no'],
    ]);
  });

  it('marks an EOL estimate, and only an estimate', () => {
    expect(render(connectionUpdate({ eolStage: 'eol', eolSource: 'auto' })).note).toBe(
      'estimated from age',
    );
    expect(render(connectionUpdate({ eolStage: 'eol', eolSource: 'observed' })).note).toBeNull();
  });

  it('lists every changed signature field', () => {
    expect(
      changesOf(
        signatureUpdate({
          groupKey: 'wormhole',
          typeId: 30715,
          wormholeCode: 'H296',
          name: 'Odd one',
          mapConnectionId: '7',
          leadsToMapSystemId: CHAIN,
          eolStage: 'eol',
          description: 'Seen\ntwice',
          expiresAt: '2027-01-02T10:00:00.000Z',
        }),
        {
          group: null,
          type: null,
          name: null,
          leads_to: OTHER,
          eol: 'none',
          notes: null,
          lifetime: '2027-01-01T09:30:00.000Z',
        },
      ),
    ).toEqual([
      ['group', 'group', '—', 'wormhole'],
      ['type', 'type', '—', 'H296'],
      ['name', 'name', '—', 'Odd one'],
      ['leads_to', 'leads to', 'Hek', 'J235410'],
      ['eol', 'EOL', 'none', '~4h'],
      ['notes', 'notes', '—', 'Seen twice'],
      ['lifetime', 'lifetime', '2027-01-01 09:30 EVE', '2027-01-02 10:00 EVE'],
    ]);
  });

  it('leaves out the resets a group or type pick carries', () => {
    expect(changesOf(signatureUpdate({ groupKey: 'relic', typeId: null, name: null }))).toEqual([
      ['group', 'group', null, 'relic'],
    ]);
    expect(
      changesOf(signatureUpdate({ typeId: 30715, wormholeCode: 'H296', name: null })),
    ).toEqual([['type', 'type', null, 'H296']]);
    expect(changesOf(signatureUpdate({ name: null }))).toEqual([['name', 'name', null, '—']]);
    expect(changesOf(signatureUpdate({ typeId: null, wormholeCode: null }))).toEqual([
      ['type', 'type', null, '—'],
    ]);
  });

  it('reads the unlinked end from the event itself', () => {
    expect(
      changesOf(signatureUpdate({ mapConnectionId: null, leadsToMapSystemId: CHAIN })),
    ).toEqual([['leads_to', 'leads to', 'J235410', '—']]);
    expect(changesOf(signatureUpdate({ mapConnectionId: null, leadsToMapSystemId: null }))).toEqual([
      ['leads_to', 'leads to', null, '—'],
    ]);
  });

  it('reports a group change as an unlink only when a link was dropped', () => {
    const withoutFarEnd = {
      groupKey: 'wormhole',
      typeId: null,
      wormholeCode: null,
      name: null,
      mapConnectionId: null,
    } as const;
    const toWormhole = { ...withoutFarEnd, leadsToMapSystemId: null };
    const groupOnly = [['group', 'group', null, 'wormhole']];
    expect(changesOf(signatureUpdate(toWormhole))).toEqual(groupOnly);
    expect(changesOf(signatureUpdate(toWormhole), { leads_to: null })).toEqual(groupOnly);
    expect(changesOf(signatureUpdate(withoutFarEnd), { leads_to: null })).toEqual(groupOnly);

    const toGas = signatureUpdate({
      groupKey: 'gas',
      typeId: null,
      name: null,
      mapConnectionId: null,
      leadsToMapSystemId: CHAIN,
    });
    const unlinked = [
      ['group', 'group', null, 'gas'],
      ['leads_to', 'leads to', 'J235410', '—'],
    ];
    expect(changesOf(toGas)).toEqual(unlinked);
    expect(changesOf(toGas, { leads_to: CHAIN })).toEqual(unlinked);
  });

  it('puts signature fields without a canonical key in the note', () => {
    const d = render(signatureUpdate({ classKind: 'anomaly', activityOverride: null }));
    expect(d.changes).toEqual([]);
    expect(d.note).toBe('scanned as anomaly · activity auto');
  });

  it('reports a note rename only when the title changed', () => {
    expect(changesOf(noteUpdate({}))).toEqual([['title', 'title', null, 'Scout rota']]);
    expect(changesOf(noteUpdate({ severity: 'red' }), { severity: 'neutral' })).toEqual([
      ['severity', 'severity', 'neutral', 'red'],
    ]);
    expect(changesOf(noteUpdate({ severity: 'red' }), { title: 'Rota', severity: 'neutral' })).toEqual(
      [
        ['title', 'title', 'Rota', 'Scout rota'],
        ['severity', 'severity', 'neutral', 'red'],
      ],
    );
  });

  it('renders a note body without markdown or colour tags', () => {
    const content = [
      '# Plan',
      '---',
      '- **Hold** the [red]static[/red]',
      '* see `intel_notes` and [the doc](https://example.com/a)',
      '> _soon_',
    ].join('\n');
    expect(changesOf(noteUpdate({ content }), { body: null })).toEqual([
      [
        'body',
        'body',
        '—',
        'Plan Hold the static see intel_notes and the doc (https://example.com/a) soon',
      ],
    ]);
  });

  it.each([
    ['> - item', 'item'],
    ['- # h', 'h'],
    ['> ---\n> - [x] done', 'done'],
    ['**a\nb** and _c\nd_', 'a b and c d'],
    ['~~**a**~~', 'a'],
    ['**a\n\nb**', '**a b**'],
    ['[d](https://e.com/a__b__c)', 'd (https://e.com/a__b__c)'],
    ['**https://e.com/a__b__c**', 'https://e.com/a__b__c'],
    ['[wiki](https://e.com/A_(b)_c "t")', 'wiki (https://e.com/A_(b)_c)'],
    ['[red](https://e.com)', 'red (https://e.com)'],
    ['[red](5 ships)[/red] [[red]doc[/red]](https://e.com)', '(5 ships) doc (https://e.com)'],
  ])('renders the note body %j as %j', (content, text) => {
    expect(changesOf(noteUpdate({ content }))).toEqual([['body', 'body', null, text]]);
  });

  it('labels each map setting under the one settings key', () => {
    const payload: MapEventPayload = {
      kind: 'map.update',
      eventId: 1,
      id: '1',
      autoEolConnections: false,
      trackAbyssalJumps: true,
    };
    const d = render(payload, { settings: { autoEolConnections: true } });
    expect(d.noun).toBe('map settings');
    expect(d.changes).toEqual([
      { key: 'settings', label: 'estimate EOL from wormhole age', from: 'on', to: 'off' },
      { key: 'settings', label: 'track abyssal jumps', from: null, to: 'on' },
    ]);
  });

  it('leaves out resubmitted map fields whose value did not change', () => {
    const payload: MapEventPayload = {
      kind: 'map.update',
      eventId: 1,
      id: '1',
      name: 'Home chain',
      deleteExpiredConnections: true,
      deleteEolConnections: true,
      autoEolConnections: false,
      trackAbyssalJumps: true,
    };
    const settings = {
      deleteExpiredConnections: true,
      deleteEolConnections: true,
      autoEolConnections: false,
      trackAbyssalJumps: false,
    };
    expect(changesOf(payload, { name: 'Home chain', settings })).toEqual([
      ['settings', 'track abyssal jumps', 'off', 'on'],
    ]);
  });

  it('keeps an EOL confirmation that re-sends the same stage', () => {
    expect(changesOf(connectionUpdate({ eolStage: 'eol' }), { eol: 'eol' })).toEqual([
      ['eol', 'EOL', '~4h', '~4h'],
    ]);
  });
});

describe('facts in the note', () => {
  it('names a new wormhole signature once, with where it leads', () => {
    const payload: MapEventPayload = {
      kind: 'signature.create',
      eventId: 1,
      ...signatureBody,
      groupKey: 'wormhole',
      wormholeCode: 'H296',
      name: 'H296',
      leadsToMapSystemId: CHAIN,
    };
    expect(render(payload).note).toBe('wormhole H296 · leads to J235410');
  });

  it('has no death facts for a connection removed before the snapshot existed', () => {
    const d = render({ kind: 'connection.delete', eventId: 1, id: '7' });
    expect(d.note).toBeNull();
    expect(d.targets.map((t) => t.label)).toEqual(['unknown system', 'unknown system']);
    expect(d.systemIds).toEqual([]);
  });

  it('gives a removed stargate its scope instead of mass and EOL', () => {
    const payload: MapEventPayload = {
      ...EVENTS['connection.delete'],
      cause: 'manual_removed',
      bornAt: '2026-12-31T19:15:00.000Z',
      scope: 'stargate',
      wormholeCode: null,
    };
    expect(render(payload).note).toBe('by hand · lived 36s · stargate');
  });

  it('names a token owner only when the caller resolved one', () => {
    const payload = EVENTS['api.token_revoked'];
    expect(render(payload).note).not.toContain('owned by');
    expect(render(payload, undefined, { ...names, tokenOwner: 'Dorn Hallix' }).note).toBe(
      'owned by Dorn Hallix · after repeated rate-limit abuse',
    );
    expect(render(payload, undefined, { ...names, tokenOwner: null }).note).toContain(
      'owned by an unknown pilot',
    );
  });
});

describe('auditSystemIds', () => {
  it('collects every system an event touches, once', () => {
    expect(auditSystemIds(EVENTS['system.updated'])).toEqual([HOME]);
    expect(auditSystemIds(EVENTS['connection.delete'])).toEqual([HOME, CHAIN]);
    expect(auditSystemIds(EVENTS['signature.update'])).toEqual([HOME, CHAIN]);
    expect(auditSystemIds(EVENTS['signature.update'], { leads_to: OTHER })).toEqual([
      HOME,
      CHAIN,
      OTHER,
    ]);
    expect(auditSystemIds(EVENTS['signature.update'], { leads_to: CHAIN })).toEqual([HOME, CHAIN]);
    expect(auditSystemIds(EVENTS['note.created'])).toEqual([]);
  });
});

describe('auditSearchText', () => {
  it('is lower case and names no pilot the event carries', () => {
    const text = auditSearchText(render(EVENTS['note.created']));
    expect(text).toBe('added note scout rota yellow');
  });
});

describe('module boundary', () => {
  it('imports neither server-only nor the DB', () => {
    const source = readFileSync('src/lib/map/auditDescribe.ts', 'utf8');
    const imported = [...source.matchAll(/^(?:import|\} from) .*?['"]([^'"]+)['"];$/gm)].map(
      (m) => m[1],
    );
    expect(imported).not.toHaveLength(0);
    expect(imported.filter((m) => m === 'server-only' || m!.startsWith('@/db'))).toEqual([]);
  });
});
