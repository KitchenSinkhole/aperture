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
  apMapEvent,
  apMapSystem,
  apUser,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import type * as blackoutModule from '@/lib/auth/blackout';
import { runAuditBackfill } from '@/lib/map/auditBackfill';
import { auditBucketSpan } from '@/lib/map/auditTime';
import type {
  AuditLogPage,
  AuditLogRow,
  AuditQueryError,
  AuditSuggestion,
  AuditSummary,
} from '@/types';

/**
 * The audit log's histogram, facet counts and filter suggestions, checked against the
 * event route, and what every audit route refuses.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-summary
 */
const run = process.env.RUN_DB_TESTS === '1';

let currentSession: Session | null = null;
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => currentSession) }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(async () => currentSession) }));

/** Not the real switch, which suites running in parallel set for themselves. */
const blackout = vi.hoisted(() => ({ active: false }));
vi.mock('@/lib/auth/blackout', async (importOriginal) => ({
  ...(await importOriginal<typeof blackoutModule>()),
  getBlackoutStatus: async () => ({ active: blackout.active, since: null, cleared: false }),
}));

const { GET: eventsRoute } = await import('@/app/api/map/[mapId]/audit/events/route');
const { GET: eventRoute } = await import('@/app/api/map/[mapId]/audit/events/[eventId]/route');
const { GET: summaryRoute } = await import('@/app/api/map/[mapId]/audit/summary/route');
const { GET: suggestRoute } = await import('@/app/api/map/[mapId]/audit/suggest/route');
const ROUTES = { events: eventsRoute, summary: summaryRoute, suggest: suggestRoute };

const REGION = 98109101;
const CONSTELLATION = 98109101;
const SYSTEM_A = 98109102;
const SYSTEM_B = 98109103;
const SYSTEM_UNUSED = 98109104;
const NAME_A = 'J810910';
// Contains the whole name of system A.
const NAME_B = 'J810910X';
const NAME_UNUSED = 'J810911';
const MAP_NAME = 'Audit Summary Test Map';
const CORPORATION = 98109201n;

const MAIN = 98109111n;
const ALT = 98109112n;
const OTHER = 98109113n;
const NO_MAIN = 98109114n;
const IDLE = 98109115n;
const CHARACTERS = [MAIN, ALT, OTHER, NO_MAIN, IDLE];
const MAIN_NAME = 'Sable Sumtest';
const ALT_NAME = 'Vex Sumtest';
const OTHER_NAME = 'Mira Sumtest';
const NO_MAIN_NAME = 'Orla Sumtest';
const IDLE_NAME = 'Idle Sumtest';

const T0 = Date.UTC(2026, 11, 5, 12);
const at = (second: number) => new Date(T0 + second * 1000);
const SPAN = { from: at(0).toISOString(), to: at(3600).toISOString() };

const accounts = { owner: 0, other: 0 };
let mapId = 0n;
let emptyMapId = 0n;
let partialIdsMapId = 0n;

type Seed = { s: number; kind: string; by?: bigint; body: Record<string, unknown> };

function seeds(a: string, b: string): Seed[] {
  const inA = { id: '9201', mapSystemId: a, sigId: 'QRT-118' };
  const inB = { id: '9202', mapSystemId: b, sigId: 'QRT-900' };
  // The ID of a signature in A, scanned again in B.
  const again = { id: '9203', mapSystemId: b, sigId: 'QRT-118' };
  const connection = { id: '9301', source: a, target: b };
  const note = {
    id: '9401',
    title: 'Rules',
    lastEditedByCharacterId: null,
    lastEditedByName: null,
    updatedAt: at(0).toISOString(),
  };
  return [
    // A drag before everything the log shows.
    { s: -50, kind: 'system.updated', by: MAIN, body: { id: a, positionX: 1, positionY: 1 } },
    { s: 0, kind: 'map.update', by: MAIN, body: { id: '1', name: 'Renamed' } },
    { s: 10, kind: 'system.updated', by: MAIN, body: { id: a, status: 'hostile' } },
    { s: 10, kind: 'system.updated', by: ALT, body: { id: b, status: 'hostile' } },
    { s: 61, kind: 'system.updated', by: OTHER, body: { id: a, tag: 'Q' } },
    { s: 62, kind: 'system.updated', by: MAIN, body: { id: a, positionX: 2, positionY: 2 } },
    { s: 300, kind: 'signature.update', by: ALT, body: { ...inA, name: 'First' } },
    { s: 301, kind: 'signature.update', by: ALT, body: { ...inB, name: 'Second' } },
    { s: 302, kind: 'signature.update', by: OTHER, body: { ...again, name: 'Third' } },
    { s: 900, kind: 'connection.update', by: OTHER, body: { ...connection, isRolling: true } },
    { s: 1800, kind: 'connection.delete', body: connection },
    { s: 1801, kind: 'signature.delete', body: inA },
    { s: 1802, kind: 'signature.delete', by: NO_MAIN, body: inB },
    { s: 2400, kind: 'note.updated', by: NO_MAIN, body: { ...note, content: 'Hold' } },
    { s: 3000, kind: 'map.delete', by: MAIN, body: { id: '1', deletedAt: at(3000).toISOString() } },
    // Undoes the delete, so it is a change and not a removal.
    { s: 3100, kind: 'map.delete', by: MAIN, body: { id: '1', deletedAt: null } },
    { s: 3200, kind: 'access.revoked', by: OTHER, body: { roleId: '1', capability: 'view' } },
    // No known schema reads it.
    { s: 3600, kind: 'signature.update', by: MAIN, body: { id: 5, sigId: 7 } },
  ];
}
const SHOWN = 16;

type Body<T> = { ok: boolean; data: T; error?: string; errors?: AuditQueryError[] };

async function request<T>(
  route: keyof typeof ROUTES,
  params: Record<string, string>,
  map = mapId,
): Promise<{ status: number; body: Body<T> }> {
  const res = await ROUTES[route](
    new NextRequest(
      `http://localhost/api/map/${map}/audit/${route}?${new URLSearchParams(params)}`,
    ),
    { params: Promise.resolve({ mapId: map.toString() }) },
  );
  return { status: res.status, body: (await res.json()) as Body<T> };
}

async function get<T>(
  route: keyof typeof ROUTES,
  params: Record<string, string>,
  map = mapId,
): Promise<T> {
  const { status, body } = await request<T>(route, { q: '', range: 'all', ...params }, map);
  expect(body.error).toBeUndefined();
  expect(status).toBe(200);
  return body.data;
}

type SummaryBody = AuditSummary & { now: string; actorsHidden?: boolean };
const summary = (params: Record<string, string>) => get<SummaryBody>('summary', params);
const suggest = (params: Record<string, string>) => get<AuditSuggestion[]>('suggest', params);
const rows = async (params: Record<string, string>): Promise<AuditLogRow[]> =>
  (await get<AuditLogPage>('events', params)).rows;

const isRemoval = (row: AuditLogRow) => row.action === 'removed';
const tally = (values: string[]) =>
  values.reduce<Record<string, number>>((sum, v) => ({ ...sum, [v]: (sum[v] ?? 0) + 1 }), {});
const nonZero = (counts: Record<string, number>) =>
  Object.fromEntries(Object.entries(counts).filter(([, count]) => count > 0));

describe.skipIf(!run)('audit summary (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Summary Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Summary Const' });
    await db.insert(universeSystem).values([
      { id: SYSTEM_A, constellationId: CONSTELLATION, name: NAME_A, security: 'C4' },
      { id: SYSTEM_B, constellationId: CONSTELLATION, name: NAME_B, security: 'C5' },
      { id: SYSTEM_UNUSED, constellationId: CONSTELLATION, name: NAME_UNUSED, security: 'C1' },
    ]);

    const users = await db.insert(apUser).values([{}, {}, {}, {}]).returning({ id: apUser.id });
    const [owner, other, noMain, idle] = users.map((user) => user.id) as [
      number,
      number,
      number,
      number,
    ];
    Object.assign(accounts, { owner, other });
    await db.insert(apCharacter).values([
      // Directors manage their corporation's maps; other members only see them.
      { ...mkChar(MAIN, owner, MAIN_NAME), isDirector: true },
      mkChar(ALT, owner, ALT_NAME),
      mkChar(OTHER, other, OTHER_NAME),
      mkChar(NO_MAIN, noMain, NO_MAIN_NAME),
      mkChar(IDLE, idle, IDLE_NAME),
    ]);
    for (const [userId, mainCharacterId] of [
      [owner, MAIN],
      [other, OTHER],
      [idle, IDLE],
    ] as const) {
      await db.update(apUser).set({ mainCharacterId }).where(eq(apUser.id, userId));
    }

    const maps = await db
      .insert(apMap)
      .values(
        [1, 2, 3].map(() => ({
          name: MAP_NAME,
          scope: 'all' as const,
          type: 'corp' as const,
          ownerCorporationId: CORPORATION,
        })),
      )
      .returning({ id: apMap.id });
    [mapId, emptyMapId, partialIdsMapId] = maps.map((map) => map.id) as [bigint, bigint, bigint];
    const systems = await db
      .insert(apMapSystem)
      .values(
        [SYSTEM_A, SYSTEM_B, SYSTEM_UNUSED].map((systemId) => ({ mapId, systemId, visible: true })),
      )
      .returning({ id: apMapSystem.id });
    const [a, b] = systems.map((system) => system.id.toString()) as [string, string];
    await db.insert(apMapEvent).values(
      seeds(a, b).map(({ s, kind, by, body }) => ({
        mapId,
        characterId: by ?? null,
        occurredAt: at(s),
        kind,
        payload: { kind, eventId: 1, ...body },
      })),
    );
    await db.insert(apMapEvent).values(
      ['ABC', 'ABC-123', 'ABC-123', 'ABC-123', 'abc-123', 'XCB-C12', 'XCB-C12', 'C'].map(
        (sigId, index) => ({
          mapId: partialIdsMapId,
          characterId: MAIN,
          occurredAt: at(index),
          kind: 'signature.update',
          payload: {
            kind: 'signature.update',
            eventId: 1,
            id: '9501',
            mapSystemId: a,
            sigId,
            name: 'Edited',
          },
        }),
      ),
    );
    await runAuditBackfill({ mapIds: [mapId, partialIdsMapId] });
  });

  beforeEach(() => {
    blackout.active = false;
    currentSession = asSession(MAIN, accounts.owner);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  describe('histogram', () => {
    const QUERIES = ['', '-source:automation', 'type:signature', 'action:removed', 'actor:vex'];

    it.each(QUERIES)('counts what the feed returns for "%s"', async (q) => {
      for (const range of [{ range: 'all' }, SPAN] as Record<string, string>[]) {
        const listed = await rows({ q, ...range });
        expect(listed.length).toBeGreaterThan(0);
        const { total, buckets } = await summary({ q, ...range });
        expect(total).toBe(listed.length);
        expect(buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(total);
        expect(buckets.reduce((sum, bucket) => sum + bucket.removed, 0)).toBe(
          listed.filter(isRemoval).length,
        );
      }
    });

    it('covers the range without gaps, each bucket counting its own events', async () => {
      const { bucketSeconds, buckets, total } = await summary(SPAN);
      expect(total).toBe(SHOWN);
      // One millisecond more than an hour, as both ends are included.
      expect(bucketSeconds).toBe(61);
      expect(buckets).toHaveLength(60);
      expect(buckets[0]!.start).toBe(SPAN.from);
      const starts = buckets.map((bucket) => Date.parse(bucket.start));
      expect(starts).toEqual(starts.map((_, index) => T0 + index * 61_000));

      // Seconds 61 and 62 are on either side of a boundary; the drag at 62 is not shown.
      expect(buckets.slice(0, 2).map((bucket) => bucket.count)).toEqual([3, 1]);
    });

    it('counts in each bar what zooming to it lists, up to a cut-off last one', async () => {
      // Its last bucket is six seconds long, and has events after the end of the range.
      const cut = { from: SPAN.from, to: at(300).toISOString() };
      for (const [params, range] of [
        [SPAN, SPAN],
        [cut, cut],
        [{ range: 'all' }, { preset: 'all' }],
      ] as const) {
        const counted = await summary(params);
        for (const { start, count, removed } of counted.buckets.filter((b) => b.count > 0)) {
          const listed = await rows(auditBucketSpan(counted, start, range));
          expect([listed.length, listed.filter(isRemoval).length]).toEqual([count, removed]);
        }
      }
    });

    it('includes both ends of a custom range', async () => {
      const moment = at(10).toISOString();
      expect(await summary({ from: moment, to: moment })).toMatchObject({
        total: 2,
        bucketSeconds: 1,
        buckets: [{ start: moment, count: 2, removed: 0 }],
      });
    });

    it('covers a range of thousands of years', async () => {
      for (const range of [
        { from: SPAN.from, to: '9999-12-31T00:00:00.000Z' },
        { from: '1970-01-01T00:00:00.000Z', to: '9999-12-31T23:59:59.999Z' },
      ]) {
        const { total, buckets } = await summary(range);
        expect(total).toBe(SHOWN);
        expect(buckets).toHaveLength(60);
        expect(buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(SHOWN);
      }
    });

    it('buckets "All" from the first event of the map, whatever the query finds', async () => {
      for (const q of ['', 'type:note', 'nothing-like-this']) {
        const { buckets, bucketSeconds, now } = await summary({ q });
        expect(buckets[0]!.start).toBe(at(0).toISOString());
        expect(buckets.length).toBeLessThanOrEqual(60);
        const last = Date.parse(buckets.at(-1)!.start);
        expect(last).toBeLessThanOrEqual(Date.parse(now));
        expect(last + bucketSeconds * 1000).toBeGreaterThan(Date.parse(now));
      }
      const { body } = await request<SummaryBody>('summary', { range: 'all' }, emptyMapId);
      expect(body.data).toMatchObject({ total: 0, buckets: [{ count: 0, removed: 0 }] });
    });

    it('defaults to the last 24 hours without automation', async () => {
      await db.insert(apMapEvent).values(
        [
          { characterId: MAIN, hoursAgo: 1 },
          { characterId: null, hoursAgo: 1 },
          { characterId: MAIN, hoursAgo: 25 },
        ].map(({ characterId, hoursAgo }) => ({
          mapId: emptyMapId,
          characterId,
          occurredAt: new Date(Date.now() - hoursAgo * 3_600_000),
          kind: 'map.restore',
          payload: { kind: 'map.restore', eventId: 1, id: '1' },
        })),
      );
      const { body } = await request<SummaryBody>('summary', {}, emptyMapId);
      expect(body.data).toMatchObject({ total: 1, facets: { automation: 1, pilots: 1 } });
      expect(body.data.buckets).toHaveLength(60);
    });
  });

  describe('facets', () => {
    it('counts types, actions, automation and pilots', async () => {
      expect((await summary({})).facets).toEqual({
        type: { system: 3, connection: 2, signature: 6, note: 1, map: 3, access: 1 },
        action: { added: 0, changed: 11, removed: 5 },
        automation: 2,
        // The alt counts as its main, and the account without a main as its character.
        pilots: 3,
      });
    });

    it.each([
      { type: 'type:signature' },
      { type: 'type:signature type:system', action: '-action:removed' },
      { type: '-type:map', source: '-source:automation' },
      { action: 'action:removed', source: 'source:automation' },
      { actor: `actor:"${MAIN_NAME}"`, action: 'action:changed' },
      { actor: `-actor:"${OTHER_NAME}"`, type: 'type:signature', other: NAME_B },
      { type: 'type:signature', source: 'source:pilot', other: 'sig:qrt-118' },
      { type: 'type:system', other: `system:${NAME_A} field:status` },
    ] as Record<string, string>[])('leaves its own key out of each count, %o', async (parts) => {
      const without = (key: string) =>
        rows({
          q: Object.entries(parts)
            .filter(([name]) => name !== key)
            .map(([, part]) => part)
            .join(' '),
        });
      const { facets, total } = await summary({ q: Object.values(parts).join(' ') });
      expect(total).toBe((await without('')).length);
      expect(nonZero(facets.type)).toEqual(
        tally((await without('type')).map((row) => row.subjectType)),
      );
      expect(nonZero(facets.action)).toEqual(
        tally((await without('action')).map((row) => row.action)),
      );
      expect(facets.automation).toBe(
        (await without('source')).filter((row) => row.source === 'automation').length,
      );
      const actors = (await without('actor')).flatMap((row) => row.actor?.mainId ?? []);
      expect(facets.pilots).toBe(new Set(actors).size);
    });
  });

  describe('suggestions', () => {
    it('offers the main for the name of an alt', async () => {
      expect(await suggest({ key: 'actor', q: 'vEx' })).toEqual([
        { value: MAIN_NAME, label: MAIN_NAME, hint: `alt “${ALT_NAME}” matches`, count: 8 },
      ]);
      expect(await suggest({ key: 'actor', q: 'sable' })).toEqual([
        { value: MAIN_NAME, label: MAIN_NAME, hint: 'main, 2 characters', count: 8 },
      ]);
    });

    it('offers the most active pilots of the range, and no one else', async () => {
      const all = await suggest({ key: 'actor', q: 'sumtest' });
      expect(all.map((s) => [s.label, s.hint])).toEqual([
        [MAIN_NAME, 'main, 2 characters'],
        [OTHER_NAME, 'main, 1 character'],
        [NO_MAIN_NAME, '1 character'],
      ]);
      expect(await suggest({ key: 'actor', q: '' })).toEqual(all);
      const late = { from: at(3150).toISOString(), to: at(3600).toISOString() };
      const active = await suggest({ key: 'actor', q: '', ...late });
      expect(active.map((s) => s.label).sort()).toEqual([OTHER_NAME, MAIN_NAME]);
      expect(await suggest({ key: 'actor', q: 'idle' })).toEqual([]);
      expect(await suggest({ key: 'actor', q: '%' })).toEqual([]);
    });

    it('offers an account first when the text is the whole name of an alt', async () => {
      const characterIds = [98109116n, 98109117n];
      const [user] = await db.insert(apUser).values({}).returning({ id: apUser.id });
      try {
        await db
          .insert(apCharacter)
          .values([
            mkChar(characterIds[0]!, user!.id, 'Quill Mainsum'),
            mkChar(characterIds[1]!, user!.id, 'Sumtest'),
          ]);
        await db
          .update(apUser)
          .set({ mainCharacterId: characterIds[0]! })
          .where(eq(apUser.id, user!.id));
        await db.insert(apMapEvent).values({
          mapId: emptyMapId,
          characterId: characterIds[1]!,
          occurredAt: at(1),
          kind: 'map.restore',
          payload: { kind: 'map.restore', eventId: 1, id: '1' },
        });
        await db.insert(apMapEvent).values(
          [2, 3].map((s) => ({
            mapId: emptyMapId,
            characterId: OTHER,
            occurredAt: at(s),
            kind: 'map.restore',
            payload: { kind: 'map.restore', eventId: 1, id: '1' },
          })),
        );
        const offered = async (q: string) =>
          (await get<AuditSuggestion[]>('suggest', { key: 'actor', q, ...SPAN }, emptyMapId)).map(
            ({ value, count }) => [value, count],
          );
        expect(await offered('sumtest')).toEqual([
          ['Quill Mainsum', 1],
          [OTHER_NAME, 2],
        ]);
        expect(await offered('sumtes')).toEqual([
          [OTHER_NAME, 2],
          ['Quill Mainsum', 1],
        ]);
      } finally {
        await db.delete(apMapEvent).where(eq(apMapEvent.mapId, emptyMapId));
        await db.delete(apUser).where(eq(apUser.id, user!.id));
        await db.delete(apCharacter).where(inArray(apCharacter.id, characterIds));
      }
    });

    it('offers systems with their class, an exact name first', async () => {
      const offered = await suggest({ key: 'system', q: NAME_A.toLowerCase() });
      expect(offered).toEqual([
        { value: NAME_A, label: NAME_A, hint: 'C4', count: 6 },
        { value: NAME_B, label: NAME_B, hint: 'C5', count: 6 },
      ]);
      expect((await suggest({ key: 'system', q: '' })).map((s) => s.label)).toEqual([
        NAME_A,
        NAME_B,
      ]);
      expect((await suggest({ key: 'system', q: '10x' })).map((s) => s.label)).toEqual([NAME_B]);
    });

    it('offers signature IDs with where they are', async () => {
      const offered = [
        { value: 'QRT-118', label: 'QRT-118', hint: 'in 2 systems', count: 3 },
        { value: 'QRT-900', label: 'QRT-900', hint: `in ${NAME_B}`, count: 2 },
      ];
      expect(await suggest({ key: 'sig', q: 'qrt' })).toEqual(offered);
      expect((await suggest({ key: 'sig', q: 'qrt-900' }))[0]).toEqual(offered[1]);
      // Not the ID in a payload no schema reads, which the log does not show.
      expect(await suggest({ key: 'sig', q: '' })).toEqual(offered);
    });

    it('counts a signature ID inside longer ones, whatever its case', async () => {
      const offer = async (q: string) =>
        (await get<AuditSuggestion[]>('suggest', { key: 'sig', q }, partialIdsMapId)).map(
          ({ value, count }) => [value, count],
        );
      expect(await offer('abc')).toEqual([
        ['ABC', 5],
        ['ABC-123', 4],
      ]);
      expect(await offer('')).toEqual([
        ['C', 8],
        ['ABC', 5],
        ['ABC-123', 4],
        ['XCB-C12', 2],
      ]);
      for (const [value, count] of await offer('')) {
        const { rows: found } = await get<AuditLogPage>(
          'events',
          { q: `sig:${value}` },
          partialIdsMapId,
        );
        expect(found).toHaveLength(count as number);
      }
    });

    it('counts what the filter it makes finds', async () => {
      for (const key of ['actor', 'system', 'sig']) {
        for (const params of [SPAN, { range: 'all' }] as Record<string, string>[]) {
          const offered = await suggest({ key, q: '', ...params });
          expect(offered.length).toBeGreaterThan(1);
          for (const { value, count } of offered) {
            expect(await rows({ q: `${key}:"${value}"`, ...params })).toHaveLength(count);
          }
        }
      }
    });
  });

  it('names and counts no pilot while actors are hidden', async () => {
    blackout.active = true;
    expect(await suggest({ key: 'actor', q: 'vex' })).toEqual([]);
    expect(await suggest({ key: 'actor', q: '' })).toEqual([]);
    expect(await suggest({ key: 'sig', q: 'qrt' })).toHaveLength(2);
    const hidden = await summary({ q: 'actor:vex' });
    expect(hidden).toMatchObject({ total: SHOWN, actorsHidden: true, facets: { pilots: null } });
    expect((await summary({ q: 'vex' })).total).toBe(0);
  });

  describe('refusals', () => {
    const different = (count: number) =>
      Array.from({ length: count }, (_, index) => `w${index}`).join(' ');

    it.each(['events', 'summary'] as const)('bounds the query of %s', async (route) => {
      const statusOf = async (q: string) => (await request(route, { q })).status;
      // A repeated term counts once, however it is written.
      expect(await statusOf('vex VEX '.repeat(300))).toBe(200);
      expect(await statusOf('-type:note '.repeat(300))).toBe(200);
      expect(await statusOf(different(20))).toBe(200);
      for (const q of [different(21), `${different(20)} sig:abc`, 'x'.repeat(1001)]) {
        const { status, body } = await request(route, { q });
        expect(status).toBe(400);
        expect(body.errors).toHaveLength(1);
        expect(body.errors![0]!.token).toBe('q');
      }
    });

    it.each([
      ['summary', { q: 'is:flagged' }],
      ['summary', { q: 'a\0b' }],
      ['summary', { range: '2h' }],
      ['summary', { from: 'yesterday', to: at(1).toISOString() }],
      ['summary', { from: at(1).toISOString(), to: '9999-12-31T23:59:59-01:00' }],
      ['suggest', { key: 'sig', from: at(1).toISOString(), to: '9999-12-31T23:59:59-01:00' }],
      ['suggest', { key: 'type' }],
      ['suggest', {}],
      ['suggest', { key: 'sig', q: 'a\0b' }],
      ['suggest', { key: 'sig', q: 'x'.repeat(1001) }],
      ['suggest', { key: 'sig', range: '2h' }],
    ] as [keyof typeof ROUTES, Record<string, string>][])(
      'refuses %s with %o',
      async (route, params) => {
        const { status, body } = await request(route, params);
        expect(status).toBe(400);
        expect(body.ok).toBe(false);
        expect(body.errors).toHaveLength(1);
        expect(body.error).toContain(body.errors![0]!.message);
      },
    );

    it('closes every audit route to a viewer without the audit capability', async () => {
      const [event] = await rows({});
      const statuses = async () => {
        const detail = await eventRoute(new NextRequest('http://localhost/'), {
          params: Promise.resolve({ mapId: mapId.toString(), eventId: event!.id }),
        });
        const others = await Promise.all([
          request('events', {}),
          request('summary', {}),
          request('suggest', { key: 'actor' }),
        ]);
        return [detail.status, ...others.map(({ status }) => status)];
      };
      expect(await statuses()).toEqual([200, 200, 200, 200]);
      currentSession = asSession(OTHER, accounts.other);
      expect(await statuses()).toEqual([403, 403, 403, 403]);
      currentSession = null;
      expect(await statuses()).toEqual([401, 401, 401, 401]);
    });
  });
});

function asSession(characterId: bigint, userId: number): Session {
  return { characterId: characterId.toString(), userId, user: { id: '0' } } as unknown as Session;
}

function mkChar(id: bigint, userId: number, name: string) {
  return {
    id,
    userId,
    name,
    ownerHash: `audit-summary-hash-${id}`,
    status: 'active' as const,
    corporationId: CORPORATION,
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
  const userIds = users.map((user) => user.userId);
  if (userIds.length) await db.delete(apUser).where(inArray(apUser.id, userIds));
  await db
    .delete(universeSystem)
    .where(inArray(universeSystem.id, [SYSTEM_A, SYSTEM_B, SYSTEM_UNUSED]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
