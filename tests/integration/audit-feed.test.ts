// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq, inArray } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import type { Session } from 'next-auth';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapApiToken,
  apMapEvent,
  apMapSystem,
  apUser,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import type * as blackoutModule from '@/lib/auth/blackout';
import { runAuditBackfill } from '@/lib/map/auditBackfill';
import { auditCursor } from '@/lib/map/auditQuery';
import { MAP_EVENT_KINDS } from '@/lib/realtime/protocol';
import type {
  AuditExtras,
  AuditLogEvent,
  AuditLogPage,
  AuditLogRow,
  AuditQueryError,
} from '@/types';

/**
 * The audit log's event routes: what each query finds, paging, Blackout and errors.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-feed
 */
const run = process.env.RUN_DB_TESTS === '1';

let currentSession: Session | null = null;
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => currentSession) }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(async () => currentSession) }));

/**
 * The viewer's Blackout standing. Not the real switch: that is one row for the whole
 * instance, which suites running in parallel set for themselves.
 */
const blackout = vi.hoisted(() => ({ active: false }));
vi.mock('@/lib/auth/blackout', async (importOriginal) => ({
  ...(await importOriginal<typeof blackoutModule>()),
  getBlackoutStatus: async () => ({ active: blackout.active, since: null, cleared: false }),
}));

const { GET: eventsRoute } = await import('@/app/api/map/[mapId]/audit/events/route');
const { GET: eventRoute } = await import('@/app/api/map/[mapId]/audit/events/[eventId]/route');

const REGION = 98108001;
const CONSTELLATION = 98108001;
const SYSTEM_A = 98108002;
const SYSTEM_B = 98108003;
const SYSTEM_C = 98108004;
const NAME_A = 'J810800';
const NAME_B = 'J810801';
// Contains the whole name of system A.
const NAME_C = 'J810800X';
const MAP_NAME = 'Audit Feed Test Map';
/** Systems of a map of its own, where a broad `system:` filter matches over a hundred. */
const WIDE_SYSTEMS = [
  ...Array.from({ length: 120 }, (_, i) => `J8109${String(i).padStart(3, '0')}`),
  ...Array.from({ length: 5 }, (_, i) => `Quiet Feed ${i}`),
].map((name, i) => ({ id: 98108100 + i, constellationId: CONSTELLATION, name, security: 'C2' }));

const MAIN = 98108011n;
const ALT = 98108012n;
const OTHER = 98108013n;
const IDLE_ALT = 98108014n;
const OUTSIDER = 98108015n;
const CHARACTERS = [MAIN, ALT, OTHER, IDLE_ALT, OUTSIDER];
const MAIN_NAME = 'Sable Feedtest';
const ALT_NAME = 'Vex Feedtest';
const OTHER_NAME = 'Sable Feedtest Junior';
// Each is part of other pilots' names. The alt's account is in the log, the outsider's is not.
const IDLE_ALT_NAME = 'Feedtest';
const OUTSIDER_NAME = 'Sable';

const T0 = Date.UTC(2026, 11, 5, 12);
const at = (second: number) => new Date(T0 + second * 1000);

const accounts = { owner: 0, other: 0 };
let mapId = 0n;
let otherMapId = 0n;
let a = '';
let b = '';
let c = '';
let tokenId = '';
/** Event id by the name a test uses for it. */
const ids: Record<string, string> = {};

const JUMPS = [
  { c: ALT.toString(), s: 670, m: 1_350_000, t: at(12).toISOString() },
  { c: null, s: null, m: 1_000_000, t: at(11).toISOString() },
];

type Seed = {
  name: string;
  /** Second after T0. */
  s: number;
  kind: string;
  by?: bigint;
  body: Record<string, unknown>;
  audit?: AuditExtras;
};

const SYSTEM_BODY = {
  alias: null,
  tag: null,
  intelNotes: null,
  status: 'unknown',
  security: 'C4',
  trueSec: null,
  effect: null,
  regionName: 'R',
  constellationName: 'C',
  statics: [],
  staticTypeIds: [],
  tradeHub: null,
  locked: false,
  lockedByCharacterId: null,
  lockedByName: null,
  rallyAt: null,
  positionX: 0,
  positionY: 0,
};

function seeds(): Seed[] {
  const connection = { id: '8101', source: a, target: b };
  const signature = { id: '8201', mapSystemId: a, sigId: 'QRT-118' };
  const note = { id: '8301', title: 'Staging rules' };
  const editor = {
    lastEditedByCharacterId: Number(MAIN),
    lastEditedByName: MAIN_NAME,
    updatedAt: at(0).toISOString(),
  };
  const token = { tokenId, label: 'Overlay' };
  return [
    {
      name: 'systemA',
      s: 1,
      kind: 'system.added',
      by: MAIN,
      body: { ...SYSTEM_BODY, id: a, systemId: SYSTEM_A, name: NAME_A },
    },
    {
      // Written before statics, the lock holder and the rally existed.
      name: 'oldSystemB',
      s: 2,
      kind: 'system.added',
      by: ALT,
      body: {
        ...Object.fromEntries(
          Object.entries(SYSTEM_BODY).filter(
            ([key]) => !/^(staticTypeIds|tradeHub|lockedBy.*|rallyAt|intelNotes)$/.test(key),
          ),
        ),
        id: b,
        systemId: SYSTEM_B,
        name: NAME_B,
      },
    },
    {
      name: 'systemC',
      s: 2,
      kind: 'system.added',
      by: OTHER,
      body: { ...SYSTEM_BODY, id: c, systemId: SYSTEM_C, name: NAME_C },
    },
    {
      name: 'status',
      s: 3,
      kind: 'system.updated',
      by: ALT,
      body: { id: a, status: 'hostile' },
      audit: { prev: { status: 'friendly' } },
    },
    {
      name: 'locked',
      s: 3,
      kind: 'system.updated',
      by: MAIN,
      body: { id: a, locked: true, lockedByCharacterId: Number(MAIN), lockedByName: MAIN_NAME },
      audit: { prev: { locked: false } },
    },
    {
      name: 'drag',
      s: 3,
      kind: 'system.updated',
      by: MAIN,
      body: { id: a, positionX: 5, positionY: 5, rallyAt: null },
    },
    {
      name: 'created',
      s: 4,
      kind: 'connection.create',
      body: {
        ...connection,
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
        createdAt: at(4).toISOString(),
      },
    },
    {
      name: 'mass',
      s: 5,
      kind: 'connection.update',
      by: OTHER,
      body: { ...connection, massStatus: 'critical' },
    },
    {
      name: 'size',
      s: 5,
      kind: 'connection.update',
      by: MAIN,
      body: { ...connection, jumpMassClass: 'm' },
    },
    {
      name: 'scanned',
      s: 6,
      kind: 'signature.create',
      by: MAIN,
      body: {
        ...signature,
        mapConnectionId: null,
        groupKey: 'wormhole',
        classKind: null,
        activityOverride: null,
        typeId: null,
        eolStage: 'none',
        wormholeCode: null,
        name: null,
        description: '100%_safe',
        expiresAt: at(9999).toISOString(),
        createdAt: at(6).toISOString(),
        updatedAt: at(6).toISOString(),
      },
    },
    {
      name: 'typed',
      s: 7,
      kind: 'signature.update',
      by: ALT,
      body: { ...signature, typeId: 30673, wormholeCode: 'O477', description: 'keep_100%_shut' },
    },
    {
      name: 'notes',
      s: 7,
      kind: 'signature.update',
      by: ALT,
      body: { ...signature, description: 'keep 1000 shut' },
    },
    { name: 'unscanned', s: 8, kind: 'signature.delete', body: signature },
    {
      name: 'note',
      s: 9,
      kind: 'note.created',
      by: MAIN,
      body: {
        ...note,
        ...editor,
        content: 'Hold here',
        severity: 'neutral',
        locked: false,
        positionX: 0,
        positionY: 0,
        createdByCharacterId: Number(MAIN),
        createdByName: MAIN_NAME,
        createdAt: at(9).toISOString(),
      },
    },
    {
      name: 'noteEdit',
      s: 9,
      kind: 'note.updated',
      by: OTHER,
      body: { ...note, ...editor, content: 'Hold there' },
    },
    { name: 'noteGone', s: 9, kind: 'note.deleted', by: MAIN, body: note },
    {
      name: 'collapsed',
      s: 13,
      kind: 'connection.delete',
      body: {
        ...connection,
        cause: 'rolled',
        bornAt: at(4).toISOString(),
        // As the death snapshot has it when nothing happened after the last jump.
        lastAliveAt: JUMPS[0]!.t,
        scope: 'wh',
        massStatus: 'critical',
      },
      audit: { jumps: JUMPS },
    },
    { name: 'systemGone', s: 14, kind: 'system.removed', by: MAIN, body: { id: b } },
    {
      name: 'mapCreate',
      s: 15,
      kind: 'map.create',
      by: MAIN,
      body: { id: '1', name: MAP_NAME, scope: 'all', type: 'private' },
    },
    { name: 'mapUpdate', s: 15, kind: 'map.update', by: MAIN, body: { id: '1', name: 'Renamed' } },
    {
      name: 'mapDelete',
      s: 15,
      kind: 'map.delete',
      by: MAIN,
      body: { id: '1', deletedAt: at(15).toISOString() },
    },
    {
      name: 'mapUndelete',
      s: 15,
      kind: 'map.delete',
      by: MAIN,
      body: { id: '1', deletedAt: null },
    },
    { name: 'mapRestore', s: 15, kind: 'map.restore', by: MAIN, body: { id: '1' } },
    { name: 'mapPurge', s: 15, kind: 'map.purge', by: MAIN, body: { id: '1' } },
    {
      name: 'granted',
      s: 16,
      kind: 'access.granted',
      by: MAIN,
      body: { roleId: '1', roleName: 'Scout', capability: 'audit_view' },
    },
    {
      name: 'revoked',
      s: 16,
      kind: 'access.revoked',
      by: MAIN,
      body: { roleId: '1', roleName: 'Scout', capability: 'audit_view' },
    },
    {
      name: 'shared',
      s: 17,
      kind: 'share.created',
      by: MAIN,
      body: {
        shareId: '1',
        label: 'Public',
        presenceMode: 'none',
        showSignatures: false,
        showConnectionSigIds: false,
        expiresAt: null,
      },
    },
    {
      name: 'unshared',
      s: 17,
      kind: 'share.revoked',
      by: MAIN,
      body: { shareId: '1', label: 'Public' },
    },
    { name: 'apiOn', s: 18, kind: 'api.enabled', by: MAIN, body: { scopes: [] } },
    { name: 'apiOff', s: 18, kind: 'api.disabled', by: MAIN, body: {} },
    {
      name: 'apiScopes',
      s: 18,
      kind: 'api.scopes_changed',
      by: MAIN,
      body: { added: [], removed: [] },
    },
    {
      name: 'tokenCreated',
      s: 19,
      kind: 'api.token_created',
      by: OTHER,
      body: { ...token, scopes: [], expiresAt: null },
    },
    {
      name: 'tokenRevoked',
      s: 19,
      kind: 'api.token_revoked',
      by: MAIN,
      body: { ...token, reason: 'manager' },
    },
    {
      name: 'tokenSuspended',
      s: 19,
      kind: 'api.token_suspended',
      body: { ...token, until: at(99).toISOString(), strike: 1 },
    },
    { name: 'unreadable', s: 20, kind: 'signature.update', by: MAIN, body: { id: 5, sigId: 7 } },
  ];
}

function asSession(characterId: bigint, userId: number): Session {
  return { characterId: characterId.toString(), userId, user: { id: '0' } } as unknown as Session;
}

type PageBody = {
  ok: boolean;
  data: AuditLogPage & { now: string; actorsHidden?: boolean };
  error?: string;
  errors?: AuditQueryError[];
};

async function request(params: Record<string, string>, map = mapId) {
  const res = await eventsRoute(
    new NextRequest(`http://localhost/api/map/${map}/audit/events?${new URLSearchParams(params)}`),
    { params: Promise.resolve({ mapId: map.toString() }) },
  );
  return { status: res.status, body: (await res.json()) as PageBody };
}

/** One page over the whole history, newest first unless `params` says otherwise. */
async function page(params: Record<string, string>) {
  const { status, body } = await request({ range: 'all', limit: '200', q: '', ...params });
  expect(body.error).toBeUndefined();
  expect(status).toBe(200);
  return body.data;
}

const nameOf = (row: AuditLogRow) => Object.keys(ids).find((name) => ids[name] === row.id)!;

/** Names of the events a query finds, oldest first. */
async function find(q: string): Promise<string[]> {
  const { rows } = await page({ q, sort: 'asc' });
  return rows.map(nameOf);
}

async function detail(eventId: string, map = mapId) {
  const res = await eventRoute(new NextRequest('http://localhost/'), {
    params: Promise.resolve({ mapId: map.toString(), eventId }),
  });
  const body = (await res.json()) as {
    data: AuditLogEvent & { now: string; actorsHidden?: boolean };
  };
  return { status: res.status, data: body.data };
}

describe.skipIf(!run)('audit feed (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Feed Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Feed Const' });
    await db.insert(universeSystem).values([
      { id: SYSTEM_A, constellationId: CONSTELLATION, name: NAME_A, security: 'C4' },
      { id: SYSTEM_B, constellationId: CONSTELLATION, name: NAME_B, security: 'C5' },
      { id: SYSTEM_C, constellationId: CONSTELLATION, name: NAME_C, security: 'C5' },
    ]);

    const [owner, other, outsider] = await db
      .insert(apUser)
      .values([{}, {}, {}])
      .returning({ id: apUser.id });
    accounts.owner = owner!.id;
    accounts.other = other!.id;
    await db
      .insert(apCharacter)
      .values([
        mkChar(MAIN, accounts.owner, MAIN_NAME),
        mkChar(ALT, accounts.owner, ALT_NAME),
        mkChar(OTHER, accounts.other, OTHER_NAME),
        mkChar(IDLE_ALT, accounts.other, IDLE_ALT_NAME),
        mkChar(OUTSIDER, outsider!.id, OUTSIDER_NAME),
      ]);
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, accounts.owner));
    await db.update(apUser).set({ mainCharacterId: OTHER }).where(eq(apUser.id, accounts.other));

    const maps = await db
      .insert(apMap)
      .values(
        [1, 2].map(() => ({
          name: MAP_NAME,
          scope: 'all' as const,
          type: 'private' as const,
          ownerCharacterId: MAIN,
        })),
      )
      .returning({ id: apMap.id });
    [mapId, otherMapId] = maps.map((m) => m.id) as [bigint, bigint];
    const systems = await db
      .insert(apMapSystem)
      .values(
        [SYSTEM_A, SYSTEM_B, SYSTEM_C].map((systemId) => ({ mapId, systemId, visible: true })),
      )
      .returning({ id: apMapSystem.id });
    [a, b, c] = systems.map((s) => s.id.toString()) as [string, string, string];
    const [token] = await db
      .insert(apMapApiToken)
      .values({
        mapId,
        userId: accounts.other,
        tokenHash: 'audit-feed-test-hash',
        tokenPrefix: 'audit',
        label: 'Overlay',
        scopes: [],
      })
      .returning({ id: apMapApiToken.id });
    tokenId = token!.id.toString();

    // Inserted newest first, so that ids run against time.
    for (const { name, s, kind, by, body, audit } of seeds().reverse()) {
      const [row] = await db
        .insert(apMapEvent)
        .values({
          mapId,
          characterId: by ?? null,
          occurredAt: at(s),
          kind,
          payload: { kind, eventId: 1, ...body },
          audit,
        })
        .returning({ id: apMapEvent.id });
      ids[name] = row!.id.toString();
    }
    // Neither a drag nor an event on another map puts the outsider in this log.
    const byOutsider = { characterId: OUTSIDER, occurredAt: at(3) };
    await db.insert(apMapEvent).values([
      {
        ...byOutsider,
        mapId,
        kind: 'system.updated',
        payload: { kind: 'system.updated', eventId: 1, id: a, positionX: 6, positionY: 6 },
      },
      {
        ...byOutsider,
        mapId: otherMapId,
        kind: 'map.restore',
        payload: { kind: 'map.restore', eventId: 1, id: '1' },
      },
    ]);
    await runAuditBackfill({ mapIds: [mapId] });
  });

  beforeEach(() => {
    blackout.active = false;
    currentSession = asSession(MAIN, accounts.owner);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('seeds every kind, and leaves a canvas drag out of the log', async () => {
    expect(new Set(seeds().map((seed) => seed.kind))).toEqual(new Set(MAP_EVENT_KINDS));
    const found = await find('');
    expect(found).toHaveLength(seeds().length - 1);
    expect(found).not.toContain('drag');
    expect((await detail(ids.drag!)).status).toBe(404);
  });

  it('describes a row with its actor, source and changes', async () => {
    const { rows, now, actorsHidden } = await page({ q: 'status friendly' });
    expect(actorsHidden).toBeUndefined();
    expect(Math.abs(Date.parse(now) - Date.now())).toBeLessThan(60_000);
    expect(rows).toEqual([
      {
        id: ids.status,
        occurredAt: at(3).toISOString(),
        kind: 'system.updated',
        source: 'pilot',
        actor: {
          mainId: MAIN.toString(),
          mainName: MAIN_NAME,
          actingId: ALT.toString(),
          actingName: ALT_NAME,
        },
        subjectType: 'system',
        subjectId: a,
        action: 'changed',
        verb: 'Changed',
        noun: 'system',
        targets: [{ kind: 'system', label: NAME_A, security: 'C4' }],
        changes: [{ key: 'status', label: 'status', from: 'friendly', to: 'hostile' }],
        note: null,
        systemIds: [a],
      },
    ]);
    const [automated] = (await page({ q: 'type:connection action:added' })).rows;
    expect(automated).toMatchObject({ source: 'automation', actor: null });
  });

  describe('search', () => {
    it('finds the signature and connection events of a system by its name', async () => {
      const inB = ['oldSystemB', 'created', 'size', 'mass', 'collapsed', 'systemGone'];
      expect(new Set(await find(`system:${NAME_B.toLowerCase()}`))).toEqual(new Set(inB));
      expect(new Set(await find(NAME_B))).toEqual(new Set(inB));

      const inA = await find(`system:${NAME_A}`);
      expect(inA).toEqual(expect.arrayContaining(['scanned', 'typed', 'unscanned', 'created']));
      // The whole name of one system is not a part of another's.
      expect(inA).not.toContain('systemC');
      expect(await find('system:J81080')).toEqual(expect.arrayContaining([...inA, 'systemC']));
      expect(await find('system:nowhere')).toEqual([]);
    });

    it('finds a wormhole type, a changed value and a field label', async () => {
      expect(await find('o477')).toEqual(['typed']);
      expect(await find('critical type:connection action:changed')).toEqual(['mass']);
      expect(await find('"max ship size"')).toEqual(['size']);
      expect(await find('field:"max ship size"')).toEqual(['size']);
      expect(await find('field:size')).toEqual(['size']);
    });

    it('requires every word, and takes % and _ literally', async () => {
      expect(await find('qrt-118 o477')).toEqual(['typed']);
      expect(await find('qrt-118 friendly')).toEqual([]);
      expect(await find('keep_100%')).toEqual(['typed']);
      expect(await find('back\\slash')).toEqual([]);
    });

    it('matches a signature ID whole or in part, on signature events only', async () => {
      const all = ['notes', 'scanned', 'typed', 'unscanned'];
      expect((await find('sig:QRT-118')).sort()).toEqual(all);
      expect((await find('sig:t-1')).sort()).toEqual(all);
      expect(await find('sig:J810')).toEqual([]);
    });

    it('matches an actor through any character of the account', async () => {
      const byOwner = await find('source:pilot -actor:"Sable Feedtest Junior"');
      expect(byOwner).toEqual(expect.arrayContaining(['systemA', 'status', 'typed', 'unreadable']));
      // The main's name also finds what the alt did, and the alt's what the main did.
      expect(await find(`actor:"${MAIN_NAME.toUpperCase()}"`)).toEqual(byOwner);
      expect(await find(`actor:"${ALT_NAME}"`)).toEqual(byOwner);
      expect(await find('actor:vex')).toEqual(byOwner);
      // A part of a name finds every account it fits.
      expect(await find('actor:sable')).toEqual(await find('source:pilot'));
      expect(await find('actor:nobody')).toEqual([]);
    });

    it('takes a whole pilot name only from accounts in the log of the map', async () => {
      const pilots = await find('source:pilot');
      // A pilot called exactly "Sable" exists, but not in this log.
      expect(await find(`actor:${OUTSIDER_NAME}`)).toEqual(pilots);
      expect(await find(`-actor:${OUTSIDER_NAME}`)).toEqual(await find('source:automation'));
      // An alt that never acted still means its account, and only that one.
      const byOther = await find(`actor:"${OTHER_NAME}"`);
      expect(byOther.length).toBeLessThan(pilots.length);
      expect(await find(`actor:${IDLE_ALT_NAME}`)).toEqual(byOther);
    });

    it('finds a pilot in free text by main and by acting name', async () => {
      expect((await find('vex')).sort()).toEqual(['notes', 'oldSystemB', 'status', 'typed']);
      expect(await find('"sable feedtest" hostile')).toEqual(['status']);
    });

    it('ORs a repeated key, ANDs different ones and subtracts exclusions', async () => {
      expect((await find('field:size field:mass')).sort()).toEqual(['mass', 'size']);
      expect(await find('field:size field:mass actor:"Sable Feedtest Junior"')).toEqual(['mass']);
      expect((await find('type:signature -action:changed')).sort()).toEqual([
        'scanned',
        'unscanned',
      ]);
      expect(await find('type:signature -action:changed -action:added')).toEqual(['unscanned']);
      // An exclusion keeps the rows it says nothing about.
      const withoutOwner = await find(`-actor:"${MAIN_NAME}"`);
      expect(withoutOwner).toEqual(
        expect.arrayContaining(['created', 'unscanned', 'mass', 'tokenSuspended']),
      );
      expect(withoutOwner).not.toContain('systemA');
      expect(await find('-sig:118 type:system')).toEqual(await find('type:system'));
      expect(await find('-system:nowhere')).toEqual(await find(''));
    });

    it('finds the same events for broad system filters as a plain comparison', async () => {
      const [map] = await db
        .insert(apMap)
        .values({ name: MAP_NAME, scope: 'all', type: 'private', ownerCharacterId: MAIN })
        .returning({ id: apMap.id });
      const wideMapId = map!.id;
      await db.insert(universeSystem).values(WIDE_SYSTEMS);
      const mapSystems = await db
        .insert(apMapSystem)
        .values(WIDE_SYSTEMS.map(({ id }) => ({ mapId: wideMapId, systemId: id, visible: true })))
        .returning({ id: apMapSystem.id, systemId: apMapSystem.systemId });
      const nameById = new Map(WIDE_SYSTEMS.map(({ id, name }) => [id, name]));
      const idByName = new Map(mapSystems.map((s) => [nameById.get(s.systemId)!, s.id]));

      // No system, only quiet ones, and one broad system at every place among up to five.
      const quiet = WIDE_SYSTEMS.slice(120).map(({ name }) => name);
      const lists: string[][] = [[], ...quiet.map((_, i) => quiet.slice(0, i + 1))];
      for (let length = 1; length <= 5; length++) {
        for (let place = 0; place < length; place++) {
          const broad = WIDE_SYSTEMS[(lists.length * 17) % 120]!.name;
          lists.push(quiet.slice(0, length).with(place, broad));
        }
      }
      const inserted = await db
        .insert(apMapEvent)
        .values(
          lists.map((names, i) => ({
            mapId: wideMapId,
            characterId: MAIN,
            occurredAt: at(i),
            kind: 'map.restore',
            payload: { kind: 'map.restore', eventId: 1, id: '1' },
            systemIds: names.map((name) => idByName.get(name)!),
          })),
        )
        .returning({ id: apMapEvent.id });

      const touches = (names: string[], text: string) =>
        names.some((name) => name.toLowerCase().includes(text));
      for (const [included, excluded] of [
        [['j8109'], []],
        [[], ['j8109']],
        [['j81090', 'j81091'], []],
        [[], ['j81090', 'j81091']],
        [['j8109', 'feed 1'], ['feed 3']],
        [['feed 0'], ['j8109', 'feed 4']],
        [['j810905', 'j810911'], ['feed 2']],
        [['j8109'], ['j81090']],
      ] as [string[], string[]][]) {
        const q = [
          ...included.map((text) => `system:"${text}"`),
          ...excluded.map((text) => `-system:"${text}"`),
        ].join(' ');
        const expected = inserted.flatMap(({ id }, i) => {
          const isIncluded =
            included.length === 0 || included.some((text) => touches(lists[i]!, text));
          const isExcluded = excluded.some((text) => touches(lists[i]!, text));
          return isIncluded && !isExcluded ? [id.toString()] : [];
        });
        expect(expected.length).toBeGreaterThan(0);
        expect(expected.length).toBeLessThan(lists.length);
        const { body } = await request({ q, range: 'all', limit: '200', sort: 'asc' }, wideMapId);
        expect(
          body.data.rows.map((row) => row.id),
          q,
        ).toEqual(expected);
      }
    });

    it('files every kind under the type and action its row shows', async () => {
      const { rows } = await page({});
      for (const type of ['system', 'connection', 'signature', 'note', 'map', 'access']) {
        const expected = rows.filter((row) => row.subjectType === type).map((row) => row.id);
        expect(expected.length).toBeGreaterThan(0);
        expect((await page({ q: `type:${type}` })).rows.map((row) => row.id)).toEqual(expected);
      }
      for (const action of ['added', 'changed', 'removed']) {
        const expected = rows.filter((row) => row.action === action).map((row) => row.id);
        expect((await page({ q: `action:${action}` })).rows.map((row) => row.id)).toEqual(expected);
      }
    });
  });

  describe('paging and range', () => {
    it.each(['desc', 'asc'] as const)('pages %s without gaps or repeats', async (sort) => {
      const whole = (await page({ sort })).rows.map((row) => row.id);
      const order = (await page({ sort })).rows.map(
        (row) => [Date.parse(row.occurredAt), Number(row.id)] as const,
      );
      const sorted = [...order].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      expect(order).toEqual(sort === 'asc' ? sorted : sorted.reverse());

      const paged: string[] = [];
      let cursor: string | null = null;
      do {
        const next: AuditLogPage = await page({ sort, limit: '2', ...(cursor && { cursor }) });
        expect(next.rows.length).toBeLessThanOrEqual(2);
        paged.push(...next.rows.map((row) => row.id));
        cursor = next.nextCursor;
      } while (cursor);
      expect(paged).toEqual(whole);
    });

    it.each(['desc', 'asc'] as const)(
      'returns only newer rows after a position, %s',
      async (sort) => {
        const all = (await page({ sort: 'asc' })).rows;
        // One of several events of the same instant.
        const index = all.findIndex((row) => row.occurredAt === at(15).toISOString()) + 2;
        const newer = all.slice(index + 1).map((row) => row.id);
        const after = auditCursor(all[index]!);
        const ordered = sort === 'asc' ? newer : [...newer].reverse();
        expect((await page({ sort, after })).rows.map((row) => row.id)).toEqual(ordered);

        const first = await page({ sort, after, limit: '3' });
        const second = await page({ sort, after, cursor: first.nextCursor! });
        expect([...first.rows, ...second.rows].map((row) => row.id)).toEqual(ordered);
        expect((await page({ after: auditCursor(all.at(-1)!) })).rows).toEqual([]);
      },
    );

    it('includes both ends of a custom range', async () => {
      const { rows } = await page({ from: at(13).toISOString(), to: at(14).toISOString() });
      expect(rows.map(nameOf)).toEqual(['systemGone', 'collapsed']);
    });

    it('defaults to the last 24 hours without automation', async () => {
      const recent = await db
        .insert(apMapEvent)
        .values(
          [MAIN, null].map((characterId) => ({
            mapId: otherMapId,
            characterId,
            occurredAt: new Date(Date.now() - 60_000),
            kind: 'map.restore',
            payload: { kind: 'map.restore', eventId: 1, id: '1' },
          })),
        )
        .returning({ id: apMapEvent.id });
      await db.insert(apMapEvent).values({
        mapId: otherMapId,
        characterId: MAIN,
        occurredAt: new Date(Date.now() - 25 * 3_600_000),
        kind: 'map.restore',
        payload: { kind: 'map.restore', eventId: 1, id: '1' },
      });
      const { body } = await request({}, otherMapId);
      expect(body.data.rows.map((row) => row.id)).toEqual([recent[0]!.id.toString()]);
    });
  });

  describe('event detail', () => {
    it('returns the stored payload and extras', async () => {
      const { status, data } = await detail(ids.collapsed!);
      expect(status).toBe(200);
      expect(data.row).toMatchObject({ id: ids.collapsed, verb: 'Removed', subjectId: '8101' });
      expect(data.payload).toMatchObject({
        cause: 'rolled',
        source: a,
        target: b,
        lastAliveAt: JUMPS[0]!.t,
      });
      expect(data.audit).toEqual({ jumps: JUMPS });
      expect(data).not.toHaveProperty('jumpsHidden');
      expect(Date.parse(data.now)).not.toBeNaN();
      expect((await detail(ids.note!)).data.payload).toMatchObject({ createdByName: MAIN_NAME });
    });

    it('does not serve another map’s event, an unknown one or a malformed id', async () => {
      expect((await detail(ids.status!, otherMapId)).status).toBe(404);
      expect((await detail('9223372036854775807')).status).toBe(404);
      expect((await detail('99999999999999999999')).status).toBe(400);
      expect((await detail('abc')).status).toBe(400);
    });
  });

  it('names a token’s owner as of now, not as stored', async () => {
    const noteOf = async (q: string) => (await page({ q })).rows.map((row) => row.note);
    expect(await noteOf('token revoked')).toEqual([`owned by ${OTHER_NAME} · by a map manager`]);
    await db.update(apUser).set({ mainCharacterId: null }).where(eq(apUser.id, accounts.other));
    try {
      expect(await noteOf('token suspended')).toEqual([
        expect.stringMatching(/^owned by an unknown pilot/),
      ]);
    } finally {
      await db.update(apUser).set({ mainCharacterId: OTHER }).where(eq(apUser.id, accounts.other));
    }
  });

  it('renders an older payload shape, and names an unreadable event by its kind', async () => {
    const { rows } = await page({});
    expect(rows.find((row) => row.id === ids.oldSystemB)).toMatchObject({
      verb: 'Added',
      targets: [{ kind: 'system', label: NAME_B }],
    });
    expect(rows.find((row) => row.id === ids.unreadable)).toMatchObject({
      kind: 'signature.update',
      verb: 'signature.update',
      subjectType: 'signature',
      action: 'changed',
      actor: { mainName: MAIN_NAME },
    });
    expect(await find('signature.update')).toEqual(['unreadable']);
    expect((await detail(ids.unreadable!)).data.payload).toMatchObject({ id: 5, sigId: 7 });
  });

  describe('with actors hidden', () => {
    beforeEach(() => {
      blackout.active = true;
    });

    it('names no pilot in any row or detail', async () => {
      const data = await page({});
      expect(data.actorsHidden).toBe(true);
      expect(data.rows).toHaveLength(seeds().length - 1);
      for (const row of data.rows) expect(row).not.toHaveProperty('actor');
      const details = await Promise.all(data.rows.map((row) => detail(row.id)));
      const text = JSON.stringify([data, details]);
      for (const name of [MAIN_NAME, ALT_NAME]) expect(text).not.toContain(name);
      for (const id of CHARACTERS) expect(text).not.toContain(id.toString());
      // The rest of the payload stays.
      expect((await detail(ids.note!)).data.payload).toMatchObject({ content: 'Hold here' });
    });

    it('ignores actor filters and does not find pilots by name', async () => {
      const all = await find('');
      expect(await find(`actor:"${ALT_NAME}"`)).toEqual(all);
      expect(await find(`-actor:"${ALT_NAME}"`)).toEqual(all);
      expect(await find('vex')).toEqual([]);
      expect(await find('feedtest')).toEqual([]);
    });

    it('says that a collapsed connection’s jumps are hidden, whatever is stored', async () => {
      const where = eq(apMapEvent.id, BigInt(ids.collapsed!));
      try {
        for (const audit of [{ jumps: JUMPS }, { jumps: [] }, null]) {
          await db.update(apMapEvent).set({ audit }).where(where);
          const { data } = await detail(ids.collapsed!);
          expect(data).toMatchObject({ actorsHidden: true, jumpsHidden: true, audit: null });
          expect(data.payload).toMatchObject({ cause: 'rolled' });
          // Left out of every delete: its presence would tell which ones had no later jump.
          expect(data.payload).not.toHaveProperty('lastAliveAt');
          const text = JSON.stringify(data);
          for (const { t, m } of JUMPS) {
            expect(text).not.toContain(t);
            expect(text).not.toContain(m.toString());
          }
        }
      } finally {
        await db
          .update(apMapEvent)
          .set({ audit: { jumps: JUMPS } })
          .where(where);
      }
      expect((await detail(ids.note!)).data).not.toHaveProperty('jumpsHidden');
    });
  });

  it.each([
    { from: 'yesterday', to: at(1).toISOString() },
    { from: at(1).toISOString() },
    { range: '2h' },
    { q: 'is:flagged' },
    { q: 'colour:red' },
    { q: 'type:planet' },
    { q: 'a\0b' },
    { from: at(1).toISOString(), to: '9999-12-31T23:59:59-01:00' },
    { cursor: 'abc' },
    { after: '9999-12-31T23:59:59-01:00_0' },
    { cursor: `${at(1).toISOString()}_99999999999999999999` },
    { after: '' },
    { limit: '0' },
    { limit: 'ten' },
  ])('refuses %o', async (params) => {
    const { status, body } = await request(params as unknown as Record<string, string>);
    expect(status).toBe(400);
    expect(body.ok).toBe(false);
    expect(body.errors).toHaveLength(1);
    expect(body.error).toContain(body.errors![0]!.message);
  });

  it('is closed to anyone without the audit capability', async () => {
    currentSession = asSession(OTHER, accounts.other);
    expect((await request({})).status).toBe(404);
    expect((await detail(ids.status!)).status).toBe(404);
    currentSession = null;
    expect((await request({})).status).toBe(401);
    expect((await detail(ids.status!)).status).toBe(401);
  });
});

function mkChar(id: bigint, userId: number, name: string) {
  return {
    id,
    userId,
    name,
    ownerHash: `audit-feed-hash-${id}`,
    status: 'active' as const,
    corporationId: 98109001n,
    allianceId: null,
  };
}

async function cleanup() {
  await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
  const users = await db
    .select({ userId: apCharacter.userId })
    .from(apCharacter)
    .where(inArray(apCharacter.id, CHARACTERS));
  await db.delete(apCharacter).where(inArray(apCharacter.id, CHARACTERS));
  const userIds = users.map((u) => u.userId);
  if (userIds.length) await db.delete(apUser).where(inArray(apUser.id, userIds));
  await db.delete(universeSystem).where(eq(universeSystem.constellationId, CONSTELLATION));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
