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
  apMapConnection,
  apMapConnectionLog,
  apMapEvent,
  apMapNote,
  apMapSystem,
  apUser,
  universeCategory,
  universeConstellation,
  universeGroup,
  universeRegion,
  universeSystem,
  universeType,
  universeWormhole,
} from '@/db/schema';
import type * as blackoutModule from '@/lib/auth/blackout';
import {
  createConnection,
  deleteConnection,
  updateConnection,
  type UpdateConnectionPatch,
} from '@/lib/map/mutations/connections';
import { queryAuditLog } from '@/lib/map/auditFeed';
import { auditRangeBounds, parseAuditQuery } from '@/lib/map/auditQuery';
import { auditTraceLogView } from '@/lib/map/auditTraceView';
import type { ActionResult } from '@/lib/map/mutations/core';
import { createNote, updateNote } from '@/lib/map/mutations/notes';
import { restoreConnection } from '@/lib/map/mutations/restoreConnection';
import { createSignature, updateSignature } from '@/lib/map/mutations/signatures';
import { addSystem, removeSystem, updateSystem } from '@/lib/map/mutations/systems';
import type { MapEventPayload } from '@/lib/realtime/protocol';
import type {
  AuditExtras,
  AuditJump,
  AuditQueryError,
  AuditTrace,
  AuditTraceSegment,
} from '@/types';

/**
 * The audit trace route: one entity's events, state lanes, jumps and people.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-trace
 */
const run = process.env.RUN_DB_TESTS === '1';

let currentSession: Session | null = null;
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => currentSession) }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(async () => currentSession) }));

/** Not the real switch: that is one row for the whole instance, which parallel suites set. */
const blackout = vi.hoisted(() => ({ active: false }));
vi.mock('@/lib/auth/blackout', async (importOriginal) => ({
  ...(await importOriginal<typeof blackoutModule>()),
  getBlackoutStatus: async () => ({ active: blackout.active, since: null, cleared: false }),
}));

const { GET: traceRoute } = await import('@/app/api/map/[mapId]/audit/trace/route');

const REGION = 98114001;
const CONSTELLATION = 98114001;
const SYSTEM_A = 98114002;
const SYSTEM_B = 98114003;
const SYSTEM_C = 98114004;
const NAME_A = 'J811400';
const NAME_B = 'J811401';
const NAME_C = 'J811402';
const CATEGORY = 98114001;
const GROUP = 98114001;
const SHIP = 98114010;
const HOLE_TYPE = 98114011;
const HOLE_CODE = 'X814';
const MAIN = 98114021n;
const ALT = 98114022n;
const OTHER = 98114023n;
const ERASED = 98114099n;
const CHARACTERS = [MAIN, ALT, OTHER];
const MAIN_NAME = 'Mira Tracetest';
const ALT_NAME = 'Vex Tracetest';
const OTHER_NAME = 'Dorn Tracetest';
const MAP_NAME = 'Audit Trace Test Map';
const HOUR = 3_600_000;

const accounts = { main: 0, other: 0 };
let mapId = 0n;
let otherMapId = 0n;
let a = 0n;
let b = 0n;
let c = 0n;

type TraceData = AuditTrace & { now: string; actorsHidden?: boolean };

async function request(params: Record<string, string>, map = mapId) {
  const res = await traceRoute(
    new NextRequest(`http://localhost/api/map/${map}/audit/trace?${new URLSearchParams(params)}`),
    { params: Promise.resolve({ mapId: map.toString() }) },
  );
  return {
    status: res.status,
    body: (await res.json()) as { data: TraceData; errors?: AuditQueryError[] },
  };
}

async function trace(type: string, id: bigint, params: Record<string, string> = {}) {
  const { status, body } = await request({ type, id: id.toString(), ...params });
  expect(status).toBe(200);
  return body.data;
}

/** Waits a little first, so that no two events share an instant. */
async function commit(action: () => Promise<ActionResult<MapEventPayload>>): Promise<bigint> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  const result = await action();
  if (!result.ok) throw new Error(result.error);
  return 'id' in result.data ? BigInt(result.data.id) : 0n;
}

const connect = (source = a, target = b, characterId: bigint | null = MAIN) =>
  commit(() =>
    createConnection({
      mapId,
      characterId,
      sourceMapSystemId: source,
      targetMapSystemId: target,
      scope: 'wh',
    }),
  );
const change = (connectionId: bigint, patch: UpdateConnectionPatch, characterId = MAIN) =>
  commit(() => updateConnection({ mapId, connectionId, characterId, patch }));
const collapse = (connectionId: bigint, characterId = OTHER) =>
  commit(() => deleteConnection({ mapId, connectionId, characterId, cause: 'manual_removed' }));
const scan = (sigId: string, mapSystemId = a) =>
  commit(() =>
    createSignature({
      mapId,
      mapSystemId,
      sigId,
      groupKey: 'wormhole',
      characterId: MAIN,
      expiresAt: new Date(Date.now() + 24 * HOUR),
    }),
  );
const link = (signatureId: bigint, mapConnectionId: bigint | null, typeId?: number) =>
  commit(() =>
    updateSignature({
      mapId,
      signatureId,
      characterId: ALT,
      patch: { mapConnectionId, ...(typeId !== undefined && { typeId }) },
    }),
  );

/** Newest first, as stored: a pilot's second jump, the alt's, one unknown. */
const JUMPS: AuditJump[] = [
  { c: OTHER.toString(), s: SHIP, m: 300_000_000, t: '2026-12-01T12:03:00.000Z' },
  { c: ALT.toString(), s: SHIP, m: 200_000_000, t: '2026-12-01T12:02:00.000Z' },
  { c: null, s: null, m: 1_000_000, t: '2026-12-01T12:01:00.000Z' },
];
async function logJumps(connectionId: bigint) {
  await db.insert(apMapConnectionLog).values(
    JUMPS.map(({ c, s, m, t }) => ({
      connectionId,
      characterId: c === null ? null : BigInt(c),
      shipTypeId: s,
      mass: BigInt(m),
      jumpedAt: new Date(t),
    })),
  );
}

const actor = (actingId: bigint, actingName: string, mainId = actingId, mainName = actingName) => ({
  mainId: mainId.toString(),
  mainName,
  actingId: actingId.toString(),
  actingName,
});
const NAMED_JUMPS = [
  { at: JUMPS[2]!.t, massKg: 1_000_000, shipName: null, pilot: null },
  {
    at: JUMPS[1]!.t,
    massKg: 200_000_000,
    shipName: 'Trace Ship',
    pilot: actor(ALT, ALT_NAME, MAIN, MAIN_NAME),
  },
  {
    at: JUMPS[0]!.t,
    massKg: 300_000_000,
    shipName: 'Trace Ship',
    pilot: actor(OTHER, OTHER_NAME),
  },
];

/** Puts an event in the log as older code wrote it. */
async function store(
  kind: string,
  id: bigint,
  occurredAt: Date,
  body: Record<string, unknown>,
  extra: { audit?: AuditExtras; characterId?: bigint; systemIds?: bigint[] } = {},
) {
  const { audit, characterId = null, systemIds = [a, b] } = extra;
  const [row] = await db
    .insert(apMapEvent)
    .values({
      mapId,
      characterId,
      occurredAt,
      kind,
      payload: { kind, eventId: 1, id: id.toString(), ...body },
      subjectId: id,
      systemIds,
      audit,
    })
    .returning({ id: apMapEvent.id });
  return row!.id.toString();
}

const ends = () => ({ source: a.toString(), target: b.toString() });
/** A create event from before the EOL stage was part of it. */
const oldCreate = () => ({
  ...ends(),
  scope: 'wh',
  massStatus: 'fresh',
  jumpMassClass: null,
  preserveMass: false,
  isRolling: false,
  eolAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
});
const hour = (n: number) => new Date(Date.UTC(2026, 11, 1, n));

/** Ids no row has, for subjects that exist only in the log. */
let nextGone = 9_811_400_000n;
const goneId = () => nextGone++;

function expectTiles(lane: AuditTraceSegment<unknown>[], from: string, to: string) {
  expect(lane[0]!.from).toBe(from);
  expect(lane.at(-1)!.to).toBe(to);
  lane.forEach((segment, index) => {
    expect(Date.parse(segment.to)).toBeGreaterThan(Date.parse(segment.from));
    if (index > 0) expect(segment.from).toBe(lane[index - 1]!.to);
  });
}
const values = <V>(lane: AuditTraceSegment<V>[]) => lane.map((segment) => segment.value);

describe.skipIf(!run)('audit trace route (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Trace Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Trace Const' });
    await db.insert(universeSystem).values(
      [
        { id: SYSTEM_A, name: NAME_A },
        { id: SYSTEM_B, name: NAME_B },
        { id: SYSTEM_C, name: NAME_C },
      ].map((system) => ({ ...system, constellationId: CONSTELLATION, security: 'C4' })),
    );
    await db.insert(universeCategory).values({ id: CATEGORY, name: 'Audit Trace Cat' });
    await db
      .insert(universeGroup)
      .values({ id: GROUP, categoryId: CATEGORY, name: 'Audit Trace Grp' });
    await db.insert(universeType).values([
      { id: SHIP, groupId: GROUP, name: 'Trace Ship' },
      { id: HOLE_TYPE, groupId: GROUP, name: 'Trace Hole' },
    ]);
    await db.insert(universeWormhole).values({ typeId: HOLE_TYPE, name: HOLE_CODE });

    const users = await db.insert(apUser).values([{}, {}]).returning({ id: apUser.id });
    accounts.main = users[0]!.id;
    accounts.other = users[1]!.id;
    const character = (id: bigint, userId: number, name: string) => ({
      id,
      userId,
      name,
      ownerHash: `hash-${id}`,
    });
    await db
      .insert(apCharacter)
      .values([
        character(MAIN, accounts.main, MAIN_NAME),
        character(ALT, accounts.main, ALT_NAME),
        character(OTHER, accounts.other, OTHER_NAME),
      ]);
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, accounts.main));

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
    [mapId, otherMapId] = maps.map((map) => map.id) as [bigint, bigint];
    const add = (systemId: number) =>
      commit(() => addSystem({ mapId, systemId, characterId: MAIN }));
    a = await add(SYSTEM_A);
    b = await add(SYSTEM_B);
    c = await add(SYSTEM_C);
  });

  beforeEach(() => {
    blackout.active = false;
    currentSession = {
      characterId: MAIN.toString(),
      userId: accounts.main,
      user: { id: '0' },
    } as unknown as Session;
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('traces a connection through its life and its collapse', async () => {
    const signatureId = await scan('TRC-100');
    const id = await connect();
    await link(signatureId, id, HOLE_TYPE);
    await change(id, { isStatic: true });
    await change(id, { massStatus: 'reduced' });
    await change(id, { eolStage: 'eol' });
    await change(id, { massStatus: 'critical', isRolling: true }, OTHER);
    await logJumps(id);

    const alive = await trace('connection', id);
    expect(alive.subject).toEqual({
      type: 'connection',
      id: id.toString(),
      targets: [
        { kind: 'system', label: NAME_A, security: 'C4' },
        { kind: 'system', label: NAME_B, security: 'C4' },
      ],
    });
    expect(alive.summary).toMatchObject({ status: 'alive', died: null, changes: 7 });
    expect(alive.connection).toMatchObject({
      cause: null,
      isStatic: true,
      wormholeCode: HOLE_CODE,
      jumps: NAMED_JUMPS,
      isJumpListCapped: false,
    });
    expectTiles(alive.connection!.lanes.mass, alive.summary.born!.at, alive.now);

    await collapse(id);
    const ended = await trace('connection', id);
    expect(ended.events.map((e) => [e.kind, e.relation])).toEqual([
      ['signature.create', 'signature'],
      ['connection.create', 'own'],
      ['signature.update', 'signature'],
      ['connection.update', 'own'],
      ['connection.update', 'own'],
      ['connection.update', 'own'],
      ['connection.update', 'own'],
      ['connection.delete', 'own'],
    ]);
    const [, created] = ended.events;
    const deleted = ended.events.at(-1)!;
    expect(ended.summary).toEqual({
      status: 'ended',
      isHidden: false,
      born: { at: created!.occurredAt, eventId: created!.id },
      died: { at: deleted.occurredAt, eventId: deleted.id },
      livedMs: Date.parse(deleted.occurredAt) - Date.parse(created!.occurredAt),
      changes: 8,
    });
    expect(ended.subject).toEqual(alive.subject);
    expect(ended.connection).toMatchObject({
      cause: 'rolled',
      isStatic: true,
      wormholeCode: HOLE_CODE,
      jumps: NAMED_JUMPS,
    });

    const { mass, eol, rolling } = ended.connection!.lanes;
    for (const lane of [mass, eol, rolling]) {
      expectTiles(lane, created!.occurredAt, deleted.occurredAt);
    }
    expect(values(mass)).toEqual(['fresh', 'reduced', 'critical']);
    expect(values(eol)).toEqual([
      { stage: 'none', isEstimated: false },
      { stage: 'eol', isEstimated: false },
    ]);
    expect(values(rolling)).toEqual([false, true]);
    // The change to critical mass and the start of rolling are one event.
    expect(rolling[1]!.from).toBe(mass[2]!.from);

    expect(ended.people).toEqual([
      { who: 'pilot', mainId: MAIN.toString(), mainName: MAIN_NAME, changes: 6, jumps: 1 },
      { who: 'pilot', mainId: OTHER.toString(), mainName: OTHER_NAME, changes: 2, jumps: 1 },
      { who: 'unknown', mainId: null, mainName: null, changes: 0, jumps: 1 },
    ]);

    const without = await trace('connection', id, { signatures: 'off' });
    expect(without.events.every((event) => event.relation === 'own')).toBe(true);
    expect(without.summary.changes).toBe(6);

    // The signature went with the connection, which is the only event to say so.
    const signature = await trace('signature', signatureId);
    expect(signature.subject.targets).toEqual([
      { kind: 'signature', label: 'TRC-100' },
      { kind: 'system', label: NAME_A, security: 'C4' },
    ]);
    expect(signature.summary).toMatchObject({
      status: 'ended',
      died: { at: deleted.occurredAt, eventId: deleted.id },
      changes: 2,
    });
    expect(signature.connection).toBeNull();
  });

  it('names no pilot and gives no jump while Blackout hides actors', async () => {
    const id = await connect();
    const signatureId = await scan('TRC-150');
    await link(signatureId, id, HOLE_TYPE);
    await commit(() =>
      updateSystem({ mapId, mapSystemId: b, characterId: OTHER, patch: { tag: 'near' } }),
    );
    await logJumps(id);
    const unused = await connect(a, c);

    const secrets = [
      'Tracetest',
      'Trace Ship',
      ...CHARACTERS.map(String),
      ...JUMPS.flatMap(({ t, m }) => [t, m.toString()]),
    ];
    for (const status of ['alive', 'ended']) {
      blackout.active = false;
      const open = await trace('connection', id, { nearby: 'on' });
      expect(new Set(open.events.map((event) => event.relation))).toEqual(
        new Set(['own', 'signature', 'nearby']),
      );
      for (const secret of secrets) expect(JSON.stringify(open)).toContain(secret);
      expect(open.connection).not.toHaveProperty('jumpsHidden');

      blackout.active = true;
      const data = await trace('connection', id, { nearby: 'on' });
      expect(data.actorsHidden).toBe(true);
      expect(data.summary.status).toBe(status);
      expect(data).not.toHaveProperty('people');
      expect(data.events.map(({ id: event, relation }) => [event, relation])).toEqual(
        open.events.map(({ id: event, relation }) => [event, relation]),
      );
      for (const event of data.events) expect(event).not.toHaveProperty('actor');
      for (const secret of secrets) expect(JSON.stringify(data)).not.toContain(secret);

      // A connection nobody jumped through looks the same.
      for (const { connection } of [data, await trace('connection', unused)]) {
        expect(connection!.jumpsHidden).toBe(true);
        expect(connection).not.toHaveProperty('jumps');
        expect(connection).not.toHaveProperty('isJumpListCapped');
      }
      if (status === 'alive') {
        await collapse(id);
        await collapse(unused);
      }
    }

    const unrecorded = goneId();
    await store('connection.delete', unrecorded, hour(5), ends());
    expect((await trace('connection', unrecorded)).connection!.jumpsHidden).toBe(true);
  });

  it('tells no jumps apart from unknown jumps', async () => {
    const unused = await connect();
    await collapse(unused);
    expect((await trace('connection', unused)).connection!.jumps).toEqual([]);

    const unrecorded = goneId();
    await store('connection.create', unrecorded, hour(0), oldCreate());
    await store('connection.delete', unrecorded, hour(5), ends());
    const old = await trace('connection', unrecorded);
    expect(old.summary).toMatchObject({ status: 'ended', livedMs: 5 * HOUR });
    expect(old.connection).toMatchObject({ jumps: null, cause: null, isStatic: null });
  });

  it('marks a full stored jump list as capped, and keeps a jump by an erased pilot', async () => {
    const id = goneId();
    await store('connection.create', id, hour(0), oldCreate());
    const jumps = Array.from({ length: 500 }, (_, i) => ({
      c: ERASED.toString(),
      s: 1_999_999_999,
      m: 500 - i,
      t: new Date(hour(1).getTime() + (500 - i) * 1000).toISOString(),
    }));
    await store('connection.delete', id, hour(5), ends(), { audit: { jumps } });
    const { connection, people } = await trace('connection', id);
    expect(connection!.isJumpListCapped).toBe(true);
    expect(connection!.jumps).toHaveLength(500);
    expect(connection!.jumps![0]).toMatchObject({ massKg: 1, shipName: null, pilot: null });
    expect(people).toContainEqual(expect.objectContaining({ who: 'unknown', jumps: 500 }));
  });

  it('does not report a connection alive that vanished without a delete event', async () => {
    const id = goneId();
    await store('connection.create', id, hour(0), { ...oldCreate(), scope: 'abyssal' });
    await store('connection.update', id, hour(2), { ...ends(), massStatus: 'reduced' });
    const { summary, connection } = await trace('connection', id);
    expect(summary).toMatchObject({ status: 'lost', died: null, livedMs: null });
    expect(connection).toMatchObject({ jumps: null, cause: null });
    expectTiles(connection!.lanes.mass, hour(0).toISOString(), hour(2).toISOString());
  });

  it('follows the signatures of a lost connection past its own last event', async () => {
    const id = goneId();
    const [linked, moved] = [goneId(), goneId()];
    const sig = (sigId: string, mapConnectionId: bigint | null) => ({
      mapSystemId: a.toString(),
      sigId,
      mapConnectionId: mapConnectionId?.toString() ?? null,
    });
    const by = { characterId: OTHER, systemIds: [a] };
    await store('connection.create', id, hour(0), { ...oldCreate(), scope: 'abyssal' });
    await store('signature.create', linked, hour(1), sig('TRC-160', id), by);
    await store('signature.update', moved, hour(2), sig('TRC-161', id), by);
    await store('signature.update', linked, hour(3), { sigId: 'TRC-160', name: 'x' }, by);
    await store('signature.update', moved, hour(4), sig('TRC-161', null), by);
    await store('signature.update', moved, hour(5), { sigId: 'TRC-161', name: 'y' }, by);

    const { events, summary, people, connection } = await trace('connection', id);
    expect(events.map((event) => [event.relation, event.occurredAt])).toEqual([
      ['own', hour(0).toISOString()],
      ...[1, 2, 3, 4].map((n) => ['signature', hour(n).toISOString()]),
    ]);
    expect(summary).toMatchObject({ status: 'lost', died: null, livedMs: null, changes: 5 });
    expect(people).toEqual([
      { who: 'pilot', mainId: OTHER.toString(), mainName: OTHER_NAME, changes: 4, jumps: 0 },
      { who: 'automation', mainId: null, mainName: null, changes: 1, jumps: 0 },
    ]);
    expectTiles(connection!.lanes.mass, hour(0).toISOString(), hour(4).toISOString());

    // Leaving the signatures out does not shorten the life.
    const without = await trace('connection', id, { signatures: 'off', nearby: 'on' });
    expect(without.summary.changes).toBe(1);
    expect(without.connection!.lanes).toEqual(connection!.lanes);
    const nearby = without.events.filter((event) => event.relation === 'nearby');
    expect(nearby.map((event) => event.id)).toEqual(
      expect.arrayContaining(events.slice(1).map((event) => event.id)),
    );
    expect(Date.parse(nearby.at(-1)!.occurredAt)).toBeLessThanOrEqual(hour(4).getTime());
  });

  it('starts a lane from what an event states, not from a placeholder', async () => {
    const id = goneId();
    await store('connection.create', id, hour(0), oldCreate());
    await store('connection.update', id, hour(2), {
      ...ends(),
      eolStage: 'eol',
      eolSource: 'auto',
    });
    await store('connection.update', id, hour(3), { ...ends(), eolStage: 'eol' });
    await store('connection.delete', id, hour(5), ends());
    const unknown = (await trace('connection', id)).connection!.lanes.eol;
    expectTiles(unknown, hour(0).toISOString(), hour(5).toISOString());
    expect(values(unknown)).toEqual([
      null,
      { stage: 'eol', isEstimated: true },
      { stage: 'eol', isEstimated: false },
    ]);

    const recorded = goneId();
    await store('connection.create', recorded, hour(0), oldCreate());
    await store(
      'connection.update',
      recorded,
      hour(2),
      { ...ends(), eolStage: 'critical' },
      { audit: { prev: { eol: 'eol' } } },
    );
    await store('connection.delete', recorded, hour(5), ends());
    expect(values((await trace('connection', recorded)).connection!.lanes.eol)).toEqual([
      { stage: 'eol', isEstimated: false },
      { stage: 'critical', isEstimated: false },
    ]);
  });

  it('keeps a restored connection one life, with its first create event as the birth', async () => {
    const id = await connect(a, c);
    await commit(() => removeSystem({ mapId, mapSystemId: c, characterId: MAIN }));
    const dormant = await trace('connection', id);
    expect(dormant.summary).toMatchObject({ status: 'alive', isHidden: true });

    const restored = await restoreConnection({ mapId, connectionId: id, characterId: MAIN });
    expect(restored.ok).toBe(true);
    const back = await trace('connection', id);
    expect(back.summary.isHidden).toBe(false);
    expect(back.events.map((event) => event.kind)).toEqual([
      'connection.create',
      'connection.create',
    ]);
    expect(back.summary.born).toEqual({
      at: back.events[0]!.occurredAt,
      eventId: back.events[0]!.id,
    });
    expect(values(back.connection!.lanes.mass)).toEqual(['fresh']);
  });

  it.each(['stargate', 'jumpbridge'] as const)(
    'reports a %s link hidden while an end system is off the map',
    async (scope) => {
      for (const [source, target] of [
        [a, c],
        [c, a],
      ] as const) {
        const id = await commit(() =>
          createConnection({
            mapId,
            characterId: MAIN,
            sourceMapSystemId: source,
            targetMapSystemId: target,
            scope,
          }),
        );
        const isHidden = async () => {
          const { summary } = await trace('connection', id);
          expect(summary).toMatchObject({ status: 'alive', died: null });
          return summary.isHidden;
        };
        expect(await isHidden()).toBe(false);
        await commit(() => removeSystem({ mapId, mapSystemId: c, characterId: MAIN }));
        expect(await isHidden()).toBe(true);
        await commit(() => addSystem({ mapId, systemId: SYSTEM_C, characterId: MAIN }));
        expect(await isHidden()).toBe(false);
        await collapse(id);
      }
    },
  );

  it('reports a signature hidden while its system is off the map', async () => {
    const id = await scan('TRC-150', c);
    const summaryOf = async () => (await trace('signature', id)).summary;
    expect(await summaryOf()).toMatchObject({ status: 'alive', isHidden: false });
    await commit(() => removeSystem({ mapId, mapSystemId: c, characterId: MAIN }));
    expect(await summaryOf()).toMatchObject({ status: 'alive', isHidden: true, died: null });
    await commit(() => addSystem({ mapId, systemId: SYSTEM_C, characterId: MAIN }));
    expect(await summaryOf()).toMatchObject({ status: 'alive', isHidden: false });
  });

  it('dates a birth the log does not hold from the row', async () => {
    const id = await connect();
    const createdAt = new Date(Date.now() - 3 * HOUR);
    await db.update(apMapConnection).set({ createdAt }).where(eq(apMapConnection.id, id));
    const { summary, connection } = await trace('connection', id);
    expect(summary.born).toEqual({ at: createdAt.toISOString(), eventId: null });
    expect(values(connection!.lanes.mass)).toEqual([null, 'fresh']);
    await collapse(id);
  });

  it('follows a signature only until it is unlinked', async () => {
    const first = await connect();
    const second = await connect(a, c);
    const signatureId = await scan('TRC-200');
    await link(signatureId, first);
    await link(signatureId, second);
    await commit(() =>
      updateSignature({
        mapId,
        signatureId,
        characterId: MAIN,
        patch: { description: 'after the move' },
      }),
    );
    const linkedEvents = async (id: bigint) =>
      (await trace('connection', id)).events.filter((event) => event.relation === 'signature');
    expect(await linkedEvents(first)).toHaveLength(3);
    expect(await linkedEvents(second)).toHaveLength(4);
    await collapse(first);
    await collapse(second);
  });

  it('adds what happened in the end systems while the connection lived', async () => {
    const before = await scan('TRC-300');
    const id = await connect();
    const during = await scan('TRC-301', b);
    await commit(() =>
      updateSystem({ mapId, mapSystemId: c, characterId: MAIN, patch: { tag: 'elsewhere' } }),
    );
    await commit(() =>
      updateSystem({ mapId, mapSystemId: a, characterId: MAIN, patch: { positionX: 9 } }),
    );
    await collapse(id);
    await scan('TRC-302');

    expect((await trace('connection', id)).events).toHaveLength(2);
    const { events, isNearbyCapped, summary, people } = await trace('connection', id, {
      nearby: 'on',
    });
    expect(events.map((event) => [event.relation, event.subjectId])).toEqual([
      ['own', id.toString()],
      ['nearby', during.toString()],
      ['own', id.toString()],
    ]);
    expect(events.some((event) => event.subjectId === before.toString())).toBe(false);
    expect(isNearbyCapped).toBe(false);
    // Nobody touched the connection by doing something next to it.
    expect(summary.changes).toBe(2);
    expect(people!.reduce((sum, person) => sum + person.changes, 0)).toBe(2);
  });

  it('traces a system over two stints on the map', async () => {
    const [system] = await db
      .insert(universeSystem)
      .values({
        id: SYSTEM_C + 1,
        constellationId: CONSTELLATION,
        name: 'J811403',
        security: 'C4',
      })
      .returning({ id: universeSystem.id });
    const add = () => commit(() => addSystem({ mapId, systemId: system!.id, characterId: MAIN }));
    const remove = (mapSystemId: bigint) =>
      commit(() => removeSystem({ mapId, mapSystemId, characterId: OTHER }));

    const id = await add();
    // Adding it again while it is there starts no stint.
    await add();
    await remove(id);
    await add();
    await commit(() =>
      updateSystem({ mapId, mapSystemId: id, characterId: MAIN, patch: { tag: 'T' } }),
    );
    const alive = await trace('system', id);
    const at = alive.events.map((event) => event.occurredAt);
    expect(alive.subject.targets).toEqual([
      { kind: 'system', label: 'J811403', security: 'C4', code: 'T' },
    ]);
    expect(alive.stints).toEqual([
      { from: at[0], to: at[2] },
      { from: at[3], to: null },
    ]);
    expect(alive.summary).toMatchObject({
      status: 'alive',
      born: { at: at[0], eventId: alive.events[0]!.id },
      died: null,
    });

    const scanned = await scan('TRC-400', id);
    await remove(id);
    const ended = await trace('system', id);
    const last = ended.events.at(-1)!;
    expect(ended.stints).toEqual([
      { from: at[0], to: at[2] },
      { from: at[3], to: last.occurredAt },
    ]);
    expect(ended.summary).toMatchObject({
      status: 'ended',
      died: { at: last.occurredAt, eventId: last.id },
      livedMs:
        Date.parse(at[2]!) - Date.parse(at[0]!) + Date.parse(last.occurredAt) - Date.parse(at[3]!),
    });
    expect(ended.connection).toBeNull();

    const everything = await trace('system', id, { nearby: 'on' });
    expect(everything.events.filter((event) => event.relation === 'nearby')).toEqual([
      expect.objectContaining({ kind: 'signature.create', subjectId: scanned.toString() }),
    ]);
  });

  it('ends a stint at the first of repeated removals', async () => {
    const remove = () => commit(() => removeSystem({ mapId, mapSystemId: c, characterId: OTHER }));
    const readd = () => commit(() => addSystem({ mapId, systemId: SYSTEM_C, characterId: MAIN }));
    await remove();
    const before = (await trace('system', c)).stints;
    await readd();
    await remove();
    await remove();

    const ended = await trace('system', c);
    const [added, removed] = ended.events.slice(-3);
    const stints = [...before, { from: added!.occurredAt, to: removed!.occurredAt }];
    const lengths = stints.map(({ from, to }) => Date.parse(to!) - Date.parse(from!));
    const livedMs = lengths.reduce((sum, length) => sum + length, 0);
    expect(ended.events.slice(-3).map((event) => event.kind)).toEqual([
      'system.added',
      'system.removed',
      'system.removed',
    ]);
    expect(ended.stints).toEqual(stints);
    expect(ended.summary).toMatchObject({
      status: 'ended',
      died: { at: removed!.occurredAt, eventId: removed!.id },
      livedMs,
    });

    await readd();
    const back = await trace('system', c);
    const from = back.events.at(-1)!.occurredAt;
    expect(back.stints).toEqual([...stints, { from, to: null }]);
    expect(back.summary).toMatchObject({
      status: 'alive',
      died: null,
      livedMs: livedMs + Date.parse(back.now) - Date.parse(from),
    });

    // Only the first removal can end a stint whose start the log does not hold.
    const old = goneId();
    const end = await store('system.removed', old, hour(1), {}, { systemIds: [old] });
    await store('system.removed', old, hour(3), {}, { systemIds: [old] });
    const { stints: unknown, summary } = await trace('system', old);
    expect(unknown).toEqual([{ from: null, to: hour(1).toISOString() }]);
    expect(summary).toMatchObject({
      status: 'ended',
      died: { at: hour(1).toISOString(), eventId: end },
      livedMs: null,
    });
  });

  it('traces a note, and counts automation as one', async () => {
    const [note] = await db
      .insert(apMapNote)
      .values({ mapId, title: 'Trace note' })
      .returning({ id: apMapNote.id });
    const { subject, summary, people } = await trace('note', note!.id);
    expect(subject.targets).toEqual([{ kind: 'title', label: 'Trace note' }]);
    expect(summary).toMatchObject({
      status: 'alive',
      isHidden: false,
      born: { eventId: null },
      changes: 0,
    });
    expect(people).toEqual([]);

    const gone = goneId();
    await store('note.deleted', gone, hour(1), { title: 'Old note' }, { systemIds: [] });
    const old = await trace('note', gone);
    expect(old.subject.targets).toEqual([{ kind: 'title', label: 'Old note' }]);
    expect(old.summary).toMatchObject({ status: 'ended', born: null, livedMs: null });
    expect(old.people).toEqual([
      { who: 'automation', mainId: null, mainName: null, changes: 1, jumps: 0 },
    ]);
  });

  it('is found in the log again by the query and range made from it', async () => {
    const signatureId = await scan('TRC-600');
    const id = await connect();
    await link(signatureId, id, HOLE_TYPE);
    await change(id, { massStatus: 'reduced' });
    await commit(() =>
      updateSystem({ mapId, mapSystemId: a, characterId: MAIN, patch: { status: 'hostile' } }),
    );
    await commit(() =>
      updateSignature({
        mapId,
        signatureId,
        characterId: MAIN,
        patch: { sigId: 'TRC-601' },
      }),
    );
    // Shares an end and the time, and must not pass for the connection.
    await connect(a, c);
    await collapse(id);
    const noteId = await commit(() =>
      createNote({
        mapId,
        characterId: MAIN,
        title: 'A "quoted" note',
        content: '',
        severity: 'neutral',
        positionX: 0,
        positionY: 0,
      }),
    );
    const editNote = (patch: { title?: string; locked?: boolean }) =>
      commit(() => updateNote({ mapId, noteId, characterId: MAIN, patch }));
    await editNote({ locked: true });

    const inLog = async (type: string, subjectId: bigint, params: Record<string, string> = {}) => {
      const traced = await trace(type, subjectId, params);
      const { q, range } = auditTraceLogView(traced);
      const { query, errors } = parseAuditQuery(q);
      expect(errors).toEqual([]);
      const { rows } = await queryAuditLog({
        mapId,
        query,
        ...auditRangeBounds(range, new Date()),
        hideActors: false,
        sort: 'asc',
        limit: 200,
      });
      const found = rows.map((row) => row.id);
      const expected = traced.events.map((event) => event.id);
      expect(expected.length).toBeGreaterThan(0);
      expect(found).toEqual(expect.arrayContaining(expected));
      return { found, expected };
    };
    const own = await inLog('connection', id, { signatures: 'off' });
    expect(own.found).toEqual(own.expected);
    await inLog('connection', id);
    await inLog('connection', id, { nearby: 'on' });
    await inLog('system', a);
    await inLog('system', a, { nearby: 'on' });
    const signature = await inLog('signature', signatureId);
    expect(signature.found).toEqual(signature.expected);
    const note = await inLog('note', noteId);
    expect(note.found).toEqual(note.expected);
    // No title finds both the events from before and those since.
    await editNote({ title: 'Renamed' });
    await inLog('note', noteId);
  });

  it('finds nothing of another map, of another type, or that never was', async () => {
    const id = await connect();
    const elsewhere = { type: 'connection', id: id.toString() };
    expect((await request(elsewhere)).status).toBe(200);
    expect((await request(elsewhere, otherMapId)).status).toBe(404);
    expect((await request({ type: 'system', id: a.toString() }, otherMapId)).status).toBe(404);
    await collapse(id);
    expect((await request(elsewhere, otherMapId)).status).toBe(404);

    const noteId = goneId();
    await store('note.deleted', noteId, hour(1), { title: 'A note' }, { systemIds: [] });
    expect((await request({ type: 'connection', id: noteId.toString() })).status).toBe(404);
    expect((await request({ type: 'note', id: '9223372036854775807' })).status).toBe(404);
  });

  it('refuses what it cannot read, and those who may not', async () => {
    const tokens = async (params: Record<string, string>) => {
      const { status, body } = await request(params);
      expect(status).toBe(400);
      return body.errors!.map((error) => error.token);
    };
    expect(await tokens({})).toEqual(['type=', 'id=']);
    expect(await tokens({ type: 'map', id: '1' })).toEqual(['type=map']);
    expect(await tokens({ type: 'note', id: '9223372036854775808' })).toEqual([
      'id=9223372036854775808',
    ]);
    expect(await tokens({ type: 'note', id: '1', nearby: 'yes' })).toEqual(['nearby=yes']);

    const params = { type: 'system', id: a.toString() };
    currentSession = {
      characterId: OTHER.toString(),
      userId: accounts.other,
      user: { id: '0' },
    } as unknown as Session;
    expect((await request(params)).status).toBe(404);
    currentSession = null;
    expect((await request(params)).status).toBe(401);
  });
});

async function cleanup() {
  const maps = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, MAP_NAME));
  const mapIds = maps.map((map) => map.id);
  if (mapIds.length > 0) {
    await db.delete(apMapEvent).where(inArray(apMapEvent.mapId, mapIds));
    // Cascades to connections, their jumps and signatures.
    await db.delete(apMapSystem).where(inArray(apMapSystem.mapId, mapIds));
    await db.delete(apMap).where(inArray(apMap.id, mapIds));
  }
  const owners = await db
    .select({ userId: apCharacter.userId })
    .from(apCharacter)
    .where(inArray(apCharacter.id, CHARACTERS));
  if (owners.length > 0) {
    // Cascades to the characters.
    await db.delete(apUser).where(
      inArray(
        apUser.id,
        owners.map((owner) => owner.userId),
      ),
    );
  }
  await db.delete(universeWormhole).where(eq(universeWormhole.typeId, HOLE_TYPE));
  await db.delete(universeType).where(inArray(universeType.id, [SHIP, HOLE_TYPE]));
  await db.delete(universeGroup).where(eq(universeGroup.id, GROUP));
  await db.delete(universeCategory).where(eq(universeCategory.id, CATEGORY));
  await db.delete(universeSystem).where(eq(universeSystem.constellationId, CONSTELLATION));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
