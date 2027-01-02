// @vitest-environment node
import { setTimeout as sleep } from 'node:timers/promises';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { desc, eq, inArray, notInArray } from 'drizzle-orm';
import type { JobHelpers } from 'graphile-worker';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apJobRun,
  apMap,
  apMapSystem,
  universeActivityGrid,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { activityGridRefresh } from '@/lib/jobs/tasks/activityGridRefresh';
import { apertureConfig } from '../../../aperture.config';

vi.mock('node:timers/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:timers/promises')>()),
  setTimeout: vi.fn(async () => {}),
}));

const run = process.env.RUN_DB_TESTS === '1';
const BATCH = apertureConfig.ACTIVITY_GRID_REFRESH_BATCH;

// One id for the region and constellation.
const FIXTURE = 98721000;
const WH = 98721001;
const WH_TWO = 98721002;
const KSPACE = 98721003;
const HIDDEN = 98721004;
const ON_DELETED_MAP = 98721005;
const OFF_MAP = 98721006;
const SYSTEMS = [WH, WH_TWO, KSPACE, HIDDEN, ON_DELETED_MAP, OFF_MAP];
const CROWD = Array.from({ length: BATCH + 5 }, (_, i) => 98721100 + i);
const OUR_IDS = [...SYSTEMS, ...CROWD];

const IN_USE = [WH, WH_TWO, KSPACE];

const OLD_GRID = new Array<number>(168).fill(1);
const NEW_ACTIVITY = { activity: { '0': { '5': 7 } } };
const NEW_GRID = Object.assign(new Array<number>(168).fill(0), { 5: 7 });

let mapId = 0n;
let deletedMapId = 0n;
let secondMapId = 0n;
let notOurs: (typeof universeActivityGrid.$inferSelect)[] = [];

const ours = inArray(universeActivityGrid.systemId, OUR_IDS);

const fetchMock = vi.fn<typeof fetch>();
const answer = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

/** The systems zKillboard was asked for, in order. Any other request fails the test. */
const asked = () =>
  fetchMock.mock.calls.map(([url]) => {
    const [, id] = /\/stats\/solarSystemID\/(\d+)\/kills\/$/.exec(String(url))!;
    return Number(id);
  });

/** Answers the nth request with the nth response, and any later one with a grid. */
function answerInTurn(...responses: Response[]) {
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

async function seed(systemId: number, ageHours: number) {
  await db.insert(universeActivityGrid).values({
    systemId,
    hours: OLD_GRID,
    fetchedAt: hoursAgo(ageHours),
  });
}

async function stored() {
  const rows = await db.select().from(universeActivityGrid).where(ours);
  return new Map(rows.map((row) => [row.systemId, row]));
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

    // The job looks at every map in the database. Systems of other maps are
    // made fresh so that it leaves them alone, and put back afterwards.
    notOurs = await db
      .select()
      .from(universeActivityGrid)
      .where(notInArray(universeActivityGrid.systemId, OUR_IDS));
    const fresh = await db
      .selectDistinct({ systemId: apMapSystem.systemId })
      .from(apMapSystem)
      .where(notInArray(apMapSystem.systemId, OUR_IDS));
    await db
      .delete(universeActivityGrid)
      .where(notInArray(universeActivityGrid.systemId, OUR_IDS));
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

  it('asks only for systems in use, and stores a missing grid as an answer', async () => {
    fetchMock.mockImplementation(async (url) =>
      answer(String(url).includes(`/${KSPACE}/`) ? {} : NEW_ACTIVITY),
    );
    expect(await runJob()).toEqual({
      due: 3,
      stored: 3,
      failed: 0,
      rateLimited: false,
      deleted: 0,
    });
    expect(asked().sort()).toEqual([...IN_USE].sort());
    const rows = await stored();
    expect(rows.get(WH)!.hours).toEqual(NEW_GRID);
    expect(rows.get(KSPACE)!.hours).toBeNull();

    // The missing grid counts as fetched, like the others.
    await runJob();
    expect(asked()).toHaveLength(3);
  });

  it('takes the never fetched first, then the oldest, and skips the fresh', async () => {
    await seed(WH, 72);
    await seed(WH_TWO, 23);
    await db.insert(apMapSystem).values([
      { mapId, systemId: CROWD[0]!, visible: true },
      { mapId, systemId: CROWD[1]!, visible: true },
    ]);
    await seed(CROWD[0]!, 25);
    await seed(CROWD[1]!, 100);
    try {
      await runJob();
    } finally {
      await db.delete(apMapSystem).where(inArray(apMapSystem.systemId, CROWD));
    }
    expect(asked()).toEqual([KSPACE, CROWD[1], WH, CROWD[0]]);
    const rows = await stored();
    expect(rows.get(WH)!.hours).toEqual(NEW_GRID);
    expect(rows.get(WH)!.fetchedAt.getTime()).toBeGreaterThan(hoursAgo(1).getTime());
    expect(rows.get(WH_TWO)!.hours).toEqual(OLD_GRID);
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
    for (const [i, id] of IN_USE.entries()) await seed(id, 100 - i);
    answerInTurn(answer(NEW_ACTIVITY), answer({}, { status: 429 }));
    expect(await runJob()).toMatchObject({ due: 3, stored: 1, failed: 0, rateLimited: true });
    expect(asked()).toEqual(IN_USE.slice(0, 2));
    const rows = await stored();
    expect(IN_USE.map((id) => rows.get(id)!.hours)).toEqual([NEW_GRID, OLD_GRID, OLD_GRID]);
  });

  it('carries on past systems that fail, leaving their rows as they were', async () => {
    for (const [i, id] of IN_USE.entries()) await seed(id, 100 - i);
    const before = await stored();
    answerInTurn(answer({}, { status: 500 }), answer({ error: 'Something else' }));
    expect(await runJob()).toMatchObject({ due: 3, stored: 1, failed: 2, rateLimited: false });
    expect(asked()).toEqual(IN_USE);
    const rows = await stored();
    expect(rows.get(WH)).toEqual(before.get(WH));
    expect(rows.get(WH_TWO)).toEqual(before.get(WH_TWO));
    expect(rows.get(KSPACE)!.hours).toEqual(NEW_GRID);
  });

  it('deletes old rows that are not in use, and spares those that are', async () => {
    const old = 31 * 24;
    for (const id of IN_USE) await seed(id, old);
    await seed(OFF_MAP, old);
    await seed(HIDDEN, old);
    await seed(ON_DELETED_MAP, 29 * 24);
    // Nothing is refreshed, so the rows in use are still old when they are spared.
    answerInTurn(answer({}, { status: 429 }));
    expect(await runJob()).toMatchObject({ stored: 0, deleted: 2 });
    expect([...(await stored()).keys()].sort()).toEqual([...IN_USE, ON_DELETED_MAP].sort());
  });

  it('ends early when the worker shuts down', async () => {
    const shutdown = new AbortController();
    fetchMock.mockImplementationOnce(async () => {
      shutdown.abort();
      return answer(NEW_ACTIVITY);
    });
    vi.mocked(sleep).mockRejectedValueOnce(new Error('aborted'));
    expect(await runJob({ abortSignal: shutdown.signal })).toMatchObject({ due: 3, stored: 1 });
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

  const map = { scope: 'all', type: 'private', name: 'activity-grid-refresh' } as const;
  const maps = await db
    .insert(apMap)
    .values([map, map, { ...map, deletedAt: new Date() }])
    .returning({ id: apMap.id, deletedAt: apMap.deletedAt });
  [mapId, secondMapId] = maps.filter((m) => m.deletedAt === null).map((m) => m.id) as [
    bigint,
    bigint,
  ];
  deletedMapId = maps.find((m) => m.deletedAt !== null)!.id;
  await db.insert(apMapSystem).values([
    { mapId, systemId: WH, visible: true },
    // On two live maps, but to be asked for once.
    { mapId: secondMapId, systemId: WH, visible: true },
    { mapId, systemId: WH_TWO, visible: true },
    { mapId, systemId: KSPACE, visible: true },
    { mapId, systemId: HIDDEN, visible: false },
    { mapId: deletedMapId, systemId: ON_DELETED_MAP, visible: true },
  ]);
}

async function cleanup() {
  await db.delete(apJobRun).where(eq(apJobRun.name, activityGridRefresh.name));
  await db.delete(universeActivityGrid).where(ours);
  await db.delete(apMap).where(eq(apMap.name, 'activity-grid-refresh'));
  await db.delete(universeSystem).where(eq(universeSystem.constellationId, FIXTURE));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, FIXTURE));
  await db.delete(universeRegion).where(eq(universeRegion.id, FIXTURE));
}
