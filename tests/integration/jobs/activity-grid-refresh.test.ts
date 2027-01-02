// @vitest-environment node
import { setTimeout as sleep } from 'node:timers/promises';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, desc, eq, inArray, isNotNull, notInArray, sql } from 'drizzle-orm';
import type { JobHelpers } from 'graphile-worker';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apJobRun,
  apMap,
  apMapSystem,
  apStructure,
  universeActivityGrid,
  universeCategory,
  universeConstellation,
  universeCorporation,
  universeGroup,
  universeRegion,
  universeSystem,
  universeType,
} from '@/db/schema';
import { activityGridRefresh } from '@/lib/jobs/tasks/activityGridRefresh';
import type { ActivityGridEntity } from '@/types';
import { apertureConfig } from '../../../aperture.config';

vi.mock('node:timers/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:timers/promises')>()),
  setTimeout: vi.fn(async () => {}),
}));

const run = process.env.RUN_DB_TESTS === '1';
const BATCH = apertureConfig.ACTIVITY_GRID_REFRESH_BATCH;

// One id for the region, constellation, category, group and type.
const FIXTURE = 98721000;
const WH = 98721001;
const WH_TWO = 98721002;
const KSPACE = 98721003;
const HIDDEN = 98721004;
const ON_DELETED_MAP = 98721005;
const OFF_MAP = 98721006;
const SYSTEMS = [WH, WH_TWO, KSPACE, HIDDEN, ON_DELETED_MAP, OFF_MAP];
const CROWD = Array.from({ length: BATCH + 5 }, (_, i) => 98721100 + i);
const OWNER = 98721011n;
const OWNER_KSPACE = 98721012n;
const OWNER_HIDDEN = 98721013n;
const OWNER_ON_DELETED_MAP = 98721014n;
const OWNERS = [OWNER, OWNER_KSPACE, OWNER_HIDDEN, OWNER_ON_DELETED_MAP];
const OUR_IDS = [...SYSTEMS, ...CROWD].map(BigInt).concat(OWNERS);

const IN_USE = [`system:${WH}`, `system:${WH_TWO}`, `system:${KSPACE}`, `corporation:${OWNER}`];

const OLD_GRID = new Array<number>(168).fill(1);
const NEW_ACTIVITY = { activity: { '0': { '5': 7 } } };
const NEW_GRID = Object.assign(new Array<number>(168).fill(0), { 5: 7 });

let mapId = 0n;
let deletedMapId = 0n;
let notOurs: (typeof universeActivityGrid.$inferSelect)[] = [];

const ours = inArray(universeActivityGrid.entityId, OUR_IDS);
const keyOf = (type: string, id: bigint | number | string) => `${type}:${id}`;

const fetchMock = vi.fn<typeof fetch>();
const answer = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

/** What zKillboard was asked for, in order. */
const asked = () =>
  fetchMock.mock.calls.map(([url]) => {
    const [, type, id] = /\/stats\/(\w+)ID\/(\d+)\/kills\/$/.exec(String(url))!;
    return keyOf(type === 'solarSystem' ? 'system' : type!, id!);
  });

/** Answers the nth request with the nth response, and any later one with a grid. */
function answerInTurn(...responses: Response[]) {
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

async function seed(key: string, ageHours: number) {
  const [type, id] = key.split(':');
  await db.insert(universeActivityGrid).values({
    entityType: type as ActivityGridEntity,
    entityId: BigInt(id!),
    hours: OLD_GRID,
    fetchedAt: hoursAgo(ageHours),
  });
}

async function stored() {
  const rows = await db.select().from(universeActivityGrid).where(ours);
  return new Map(rows.map((row) => [keyOf(row.entityType, row.entityId), row]));
}

/** Runs the job and returns the note it left on `ap_job_run`. */
async function runJob(helpers: Partial<JobHelpers> = {}) {
  await activityGridRefresh.run(null, helpers as JobHelpers);
  const [row] = await db
    .select()
    .from(apJobRun)
    .where(eq(apJobRun.name, activityGridRefresh.name))
    .orderBy(desc(apJobRun.id))
    .limit(1);
  expect(row!.success).toBe(true);
  return row!.notes;
}

describe.skipIf(!run)('activity-grid-refresh (real Postgres, stubbed fetch)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await insertFixtures();

    // The job looks at every map in the database. Entities of other maps are
    // made fresh so that it leaves them alone, and put back afterwards.
    notOurs = await db
      .select()
      .from(universeActivityGrid)
      .where(notInArray(universeActivityGrid.entityId, OUR_IDS));
    const systems = await db
      .selectDistinct({ entityId: sql`${apMapSystem.systemId}`.mapWith(BigInt) })
      .from(apMapSystem)
      .where(notInArray(apMapSystem.systemId, [...SYSTEMS, ...CROWD]));
    const owners = await db
      .selectDistinct({ entityId: sql`${apStructure.ownerCorporationId}`.mapWith(BigInt) })
      .from(apStructure)
      .where(
        and(
          isNotNull(apStructure.ownerCorporationId),
          notInArray(apStructure.ownerCorporationId, OWNERS),
        ),
      );
    await db
      .delete(universeActivityGrid)
      .where(notInArray(universeActivityGrid.entityId, OUR_IDS));
    const fresh = [
      ...systems.map((s) => ({ entityType: 'system' as const, ...s })),
      ...owners.map((o) => ({ entityType: 'corporation' as const, ...o })),
    ];
    if (fresh.length > 0) await db.insert(universeActivityGrid).values(fresh);
  });

  beforeEach(async () => {
    await db.delete(universeActivityGrid).where(ours);
    vi.mocked(sleep).mockClear();
    fetchMock.mockReset().mockImplementation(async () => answer(NEW_ACTIVITY));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  afterAll(async () => {
    await db.delete(universeActivityGrid);
    if (notOurs.length > 0) await db.insert(universeActivityGrid).values(notOurs);
    await cleanup();
    await pool.end();
  });

  it('asks only for entities in use, and stores a missing grid as an answer', async () => {
    fetchMock.mockImplementation(async (url) =>
      answer(String(url).includes('corporationID') ? { error: 'Invalid type or id' } : NEW_ACTIVITY),
    );
    expect(await runJob()).toEqual({
      due: 4,
      stored: 4,
      failed: 0,
      rateLimited: false,
      deleted: 0,
    });
    expect(asked().sort()).toEqual([...IN_USE].sort());
    const rows = await stored();
    expect(rows.get(keyOf('system', WH))!.hours).toEqual(NEW_GRID);
    expect(rows.get(keyOf('corporation', OWNER))!.hours).toBeNull();

    // The missing grid counts as fetched, like the others.
    await runJob();
    expect(asked()).toHaveLength(4);
  });

  it('takes the never fetched first, then the oldest, and skips the fresh', async () => {
    await seed(keyOf('system', WH), 25);
    await seed(keyOf('system', WH_TWO), 23);
    await seed(keyOf('system', KSPACE), 72);
    await runJob();
    expect(asked()).toEqual([
      keyOf('corporation', OWNER),
      keyOf('system', KSPACE),
      keyOf('system', WH),
    ]);
    const rows = await stored();
    expect(rows.get(keyOf('system', WH))!.hours).toEqual(NEW_GRID);
    expect(rows.get(keyOf('system', WH))!.fetchedAt.getTime()).toBeGreaterThan(
      hoursAgo(1).getTime(),
    );
    expect(rows.get(keyOf('system', WH_TWO))!.hours).toEqual(OLD_GRID);
  });

  it('stops at the cap, pausing between requests, and leaves the rest to the next run', async () => {
    await db
      .insert(apMapSystem)
      .values(CROWD.map((systemId) => ({ mapId, systemId, visible: true })));
    try {
      await runJob();
      expect(asked()).toHaveLength(BATCH);
      expect(vi.mocked(sleep).mock.calls.map(([ms]) => ms)).toEqual(
        new Array(BATCH - 1).fill(apertureConfig.ACTIVITY_GRID_REQUEST_INTERVAL_MS),
      );
      await runJob();
      expect(new Set(asked()).size).toBe(CROWD.length + IN_USE.length);
      expect(asked()).toHaveLength(CROWD.length + IN_USE.length);
    } finally {
      await db.delete(apMapSystem).where(inArray(apMapSystem.systemId, CROWD));
    }
  });

  it('ends the run at a rate limit and keeps what it stored', async () => {
    const order = IN_USE;
    for (const [i, key] of order.entries()) await seed(key, 100 - i);
    answerInTurn(answer(NEW_ACTIVITY), answer({}, { status: 429 }));
    expect(await runJob()).toMatchObject({ due: 4, stored: 1, failed: 0, rateLimited: true });
    expect(asked()).toEqual(order.slice(0, 2));
    const rows = await stored();
    expect(order.map((key) => rows.get(key)!.hours)).toEqual([
      NEW_GRID,
      OLD_GRID,
      OLD_GRID,
      OLD_GRID,
    ]);
  });

  it('carries on past entities that fail, leaving their rows as they were', async () => {
    const order = IN_USE;
    for (const [i, key] of order.entries()) await seed(key, 100 - i);
    const before = await stored();
    answerInTurn(answer({}, { status: 500 }), answer({ error: 'Something else' }));
    expect(await runJob()).toMatchObject({ due: 4, stored: 2, failed: 2, rateLimited: false });
    expect(asked()).toEqual(order);
    const rows = await stored();
    expect(rows.get(order[0]!)).toEqual(before.get(order[0]!));
    expect(rows.get(order[1]!)).toEqual(before.get(order[1]!));
    expect(rows.get(order[2]!)!.hours).toEqual(NEW_GRID);
    expect(rows.get(order[3]!)!.hours).toEqual(NEW_GRID);
  });

  it('deletes old rows that are not in use, and spares those that are', async () => {
    const old = 31 * 24;
    for (const key of IN_USE) await seed(key, old);
    await seed(keyOf('system', OFF_MAP), old);
    await seed(keyOf('system', HIDDEN), old);
    await seed(keyOf('corporation', OWNER_KSPACE), old);
    // Same id as a system in use, but not that system.
    await seed(keyOf('corporation', WH_TWO), old);
    await seed(keyOf('system', ON_DELETED_MAP), 29 * 24);
    // Nothing is refreshed, so the rows in use are still old when they are spared.
    answerInTurn(answer({}, { status: 429 }));
    expect(await runJob()).toMatchObject({ stored: 0, deleted: 4 });
    expect([...(await stored()).keys()].sort()).toEqual(
      [...IN_USE, keyOf('system', ON_DELETED_MAP)].sort(),
    );
  });

  it('ends early when the worker shuts down', async () => {
    const shutdown = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      shutdown.abort();
      return answer(NEW_ACTIVITY);
    });
    vi.mocked(sleep).mockRejectedValueOnce(new Error('aborted'));
    expect(await runJob({ abortSignal: shutdown.signal })).toMatchObject({ due: 4, stored: 1 });
    expect(asked()).toHaveLength(1);
  });
});

async function insertFixtures() {
  await db.insert(universeRegion).values({ id: FIXTURE, name: 'Activity Grid Region' });
  await db
    .insert(universeConstellation)
    .values({ id: FIXTURE, regionId: FIXTURE, name: 'Activity Grid Const' });
  await db.insert(universeSystem).values(
    [...SYSTEMS, ...CROWD].map((id) => ({
      id,
      constellationId: FIXTURE,
      name: `Activity Grid ${id}`,
      security: id === KSPACE ? '0.0' : 'C5',
    })),
  );
  await db.insert(universeCategory).values({ id: FIXTURE, name: 'Activity Grid Cat' });
  await db
    .insert(universeGroup)
    .values({ id: FIXTURE, categoryId: FIXTURE, name: 'Activity Grid Grp' });
  await db
    .insert(universeType)
    .values({ id: FIXTURE, groupId: FIXTURE, name: 'Activity Grid Type' });
  await db
    .insert(universeCorporation)
    .values(OWNERS.map((id) => ({ id, name: `Activity Grid Corp ${id}` })));

  const map = { scope: 'all', type: 'private', name: 'activity-grid-refresh' } as const;
  const maps = await db
    .insert(apMap)
    .values([map, { ...map, deletedAt: new Date() }])
    .returning({ id: apMap.id, deletedAt: apMap.deletedAt });
  mapId = maps.find((m) => m.deletedAt === null)!.id;
  deletedMapId = maps.find((m) => m.deletedAt !== null)!.id;
  await db.insert(apMapSystem).values([
    { mapId, systemId: WH, visible: true },
    { mapId, systemId: WH_TWO, visible: true },
    { mapId, systemId: KSPACE, visible: true },
    { mapId, systemId: HIDDEN, visible: false },
    { mapId: deletedMapId, systemId: ON_DELETED_MAP, visible: true },
  ]);

  const structure = (systemId: number, ownerCorporationId: bigint | null) => ({
    systemId,
    ownerCorporationId,
    name: 'Activity Grid Structure',
    structureTypeId: FIXTURE,
    scope: 'corp' as const,
    scopeCorporationId: 98721099n,
  });
  await db
    .insert(apStructure)
    .values([
      structure(WH, OWNER),
      structure(WH_TWO, OWNER),
      structure(WH, null),
      structure(KSPACE, OWNER_KSPACE),
      structure(HIDDEN, OWNER_HIDDEN),
      structure(ON_DELETED_MAP, OWNER_ON_DELETED_MAP),
    ]);
}

async function cleanup() {
  await db.delete(apJobRun).where(eq(apJobRun.name, activityGridRefresh.name));
  await db.delete(universeActivityGrid).where(ours);
  await db.delete(apStructure).where(eq(apStructure.structureTypeId, FIXTURE));
  await db.delete(apMap).where(eq(apMap.name, 'activity-grid-refresh'));
  await db.delete(universeCorporation).where(inArray(universeCorporation.id, OWNERS));
  await db.delete(universeType).where(eq(universeType.id, FIXTURE));
  await db.delete(universeGroup).where(eq(universeGroup.id, FIXTURE));
  await db.delete(universeCategory).where(eq(universeCategory.id, FIXTURE));
  await db.delete(universeSystem).where(eq(universeSystem.constellationId, FIXTURE));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, FIXTURE));
  await db.delete(universeRegion).where(eq(universeRegion.id, FIXTURE));
}
