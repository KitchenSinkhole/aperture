// @vitest-environment node
import { parse } from 'csv-parse/sync';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq, inArray, sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import type { Session } from 'next-auth';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, pool } from '@/db/client';
import { apCharacter, apMap, apMapEvent, apUser } from '@/db/schema';
import type * as blackoutModule from '@/lib/auth/blackout';
import type { AuditLogPage, AuditLogRow, AuditQueryError } from '@/types';

/**
 * The audit export: the same events as the feed in both formats, its limit, cells a
 * spreadsheet could run, and Blackout.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-export
 */
const run = process.env.RUN_DB_TESTS === '1';

let currentSession: Session | null = null;
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => currentSession) }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(async () => currentSession) }));

/** The viewer's Blackout standing, mocked because the real switch is one for the instance. */
const blackout = vi.hoisted(() => ({ active: false }));
vi.mock('@/lib/auth/blackout', async (importOriginal) => ({
  ...(await importOriginal<typeof blackoutModule>()),
  getBlackoutStatus: async () => ({ active: blackout.active, since: null, cleared: false }),
}));

const { GET: eventsRoute } = await import('@/app/api/map/[mapId]/audit/events/route');
const { GET: exportRoute } = await import('@/app/api/map/[mapId]/audit/export/route');

const MAIN = 98118011n;
const ALT = 98118012n;
const OUTSIDER = 98118013n;
const CHARACTERS = [MAIN, ALT, OUTSIDER];
const MAIN_NAME = 'Sable Exporttest';
const ALT_NAME = 'Vex Exporttest';
const MAP_NAME = 'Audit Export Test Map';
const LIMIT = 10_000;
const MANY = LIMIT + 5;

const T0 = Date.UTC(2026, 11, 6, 12);
const at = (second: number) => new Date(T0 + second * 1000);

const accounts = { owner: 0, outsider: 0 };
let mapId = 0n;
/** Has more events than one export holds. */
let largeMapId = 0n;

const JUMPS = [{ c: ALT.toString(), s: 670, m: 1_350_000, t: at(4).toISOString() }];

/** Note titles and the cells they become, each of which is a cell of its own. */
const TITLE_CELLS: Record<string, string> = {
  '=HYPERLINK("http://evil.test","x")': '\'=HYPERLINK("http://evil.test","x")',
  '+1': "'+1",
  '-1': "'-1",
  '@SUM(A1)': "'@SUM(A1)",
  '  =1+1': "  '=1+1",
  '＝1+1': "'＝1+1",
  'semicolon;=1+1': "semicolon;'=1+1",
  'quoted;"=1+1"': 'quoted;"\'=1+1"',
  'twice;=1;\t-1': "twice;'=1;\t'-1",
  'tab\t@SUM(A1)': "tab\t'@SUM(A1)",
  'line\n=1+1': "line\n'=1+1",
  'line\r\n\r\n+1': "line\r\n\r\n'+1",
  'Say "hi", a=b; done': 'Say "hi", a=b; done',
  'C1-C2, -5; x\ty\nz @ 4': 'C1-C2, -5; x\ty\nz @ 4',
};
const TITLES = Object.keys(TITLE_CELLS);

const RUNS_AS_FORMULA = /^\s*[=+\-@＝＋－＠]/;

const NO_ACTOR_TITLES = [
  'EVE time',
  'Source',
  'Action',
  'Target',
  'Changes',
  'Details',
  'Kind',
  'Event ID',
];

const note = (id: number, title: string) => ({
  kind: 'note.deleted',
  by: ALT,
  body: { id: String(id), title },
});

const SEEDS: { kind: string; by?: bigint; body: Record<string, unknown>; audit?: object }[] = [
  {
    kind: 'map.update',
    by: MAIN,
    body: { id: '1', name: 'New name' },
    audit: { prev: { name: 'Old name' } },
  },
  { kind: 'map.restore', by: ALT, body: { id: '1' } },
  { kind: 'signature.delete', body: { id: '8201', mapSystemId: '1', sigId: 'QRT-118' } },
  {
    kind: 'connection.delete',
    by: MAIN,
    body: {
      id: '8101',
      source: '1',
      target: '2',
      cause: 'rolled',
      bornAt: at(0).toISOString(),
      lastAliveAt: at(4).toISOString(),
    },
    audit: { jumps: JUMPS },
  },
  ...TITLES.map((title, i) => note(8300 + i, title)),
];

const asSession = (characterId: bigint, userId: number) =>
  ({ characterId: characterId.toString(), userId, user: { id: '0' } }) as unknown as Session;

/** The whole history and every event, unless `params` says otherwise. */
const query = (params: Record<string, string>) =>
  new URLSearchParams({ q: '', ...('from' in params ? {} : { range: 'all' }), ...params });

async function download(params: Record<string, string>, map = mapId) {
  const res = await exportRoute(
    new NextRequest(`http://localhost/api/map/${map}/audit/export?${query(params)}`),
    { params: Promise.resolve({ mapId: map.toString() }) },
  );
  return {
    res,
    text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()),
  };
}

type JsonExport = { now: string; actorsHidden?: true; isComplete: boolean; rows: AuditLogRow[] };

async function exportJson(params: Record<string, string>, map = mapId) {
  const { res, text } = await download({ ...params, format: 'json' }, map);
  expect(res.status).toBe(200);
  return JSON.parse(text) as JsonExport;
}

/** The rows of the CSV by their column titles. */
async function exportCsv(params: Record<string, string>, map = mapId) {
  const { res, text } = await download({ ...params, format: 'csv' }, map);
  expect(res.status).toBe(200);
  return parse(text, { bom: true, columns: true }) as Record<string, string>[];
}

/**
 * The cells a spreadsheet makes of a file with its own separator. As in Excel, a quote opens
 * a quoted part only at the start of a cell, and text after the closing one still belongs to it.
 */
function splitCells(text: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let isStart = true;
  let isQuoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[(i += 1)];
      else isQuoted = false;
    } else if (char === separator || char === '\r' || char === '\n') {
      cells.push(cell);
      cell = '';
      isStart = true;
      continue;
    } else if (char === '"' && isStart) isQuoted = true;
    else cell += char;
    isStart = false;
  }
  return [...cells, cell];
}

/** Every row of the feed for a view, page by page. */
async function feed(params: Record<string, string>): Promise<AuditLogRow[]> {
  const rows: AuditLogRow[] = [];
  let cursor: string | null = null;
  do {
    const position: Record<string, string> = cursor === null ? {} : { cursor };
    const res = await eventsRoute(
      new NextRequest(
        `http://localhost/api/map/${mapId}/audit/events?${query({ ...params, ...position, limit: '3' })}`,
      ),
      { params: Promise.resolve({ mapId: mapId.toString() }) },
    );
    const { data } = (await res.json()) as { data: AuditLogPage };
    rows.push(...data.rows);
    cursor = data.nextCursor;
  } while (cursor !== null);
  return rows;
}

describe.skipIf(!run)('audit export (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    const [owner, outsider] = await db.insert(apUser).values([{}, {}]).returning({ id: apUser.id });
    accounts.owner = owner!.id;
    accounts.outsider = outsider!.id;
    await db
      .insert(apCharacter)
      .values([
        mkChar(MAIN, accounts.owner, MAIN_NAME),
        mkChar(ALT, accounts.owner, ALT_NAME),
        mkChar(OUTSIDER, accounts.outsider, 'Outsider Exporttest'),
      ]);
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, accounts.owner));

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
    [mapId, largeMapId] = maps.map((map) => map.id) as [bigint, bigint];

    // Two to an instant and the later ones first, so that only the log's order is right.
    await db.insert(apMapEvent).values(
      SEEDS.map(({ kind, by, body, audit }, i) => ({
        mapId,
        characterId: by ?? null,
        occurredAt: at(Math.floor(i / 2) + 1),
        kind,
        payload: { kind, eventId: 1, ...body },
        audit,
      })).reverse(),
    );
    await db.execute(sql`
      insert into ap_map_event (map_id, character_id, occurred_at, kind, payload)
      select ${largeMapId}, ${MAIN}, ${at(0).toISOString()}::timestamptz + n * interval '1 second',
        'map.restore', '{"kind": "map.restore", "eventId": 1, "id": "1"}'::jsonb
      from generate_series(1, ${MANY}::int) n`);
  }, 60_000);

  beforeEach(() => {
    blackout.active = false;
    currentSession = asSession(MAIN, accounts.owner);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  }, 60_000);

  it.each<Record<string, string>>([
    { q: '' },
    { q: '', sort: 'asc' },
    { q: `-source:automation type:note type:map actor:"${ALT_NAME}"` },
    // Both ends count, as in the feed.
    { from: at(2).toISOString(), to: at(4).toISOString(), sort: 'asc' },
  ])('holds the events of the feed in its order for %o', async (view) => {
    const rows = await feed(view);
    expect(rows.length).toBeGreaterThan(3);
    const json = await exportJson(view);
    expect(json.rows).toEqual(rows);
    expect(json.isComplete).toBe(true);
    expect(json).not.toHaveProperty('actorsHidden');
    const csv = await exportCsv(view);
    expect(csv.map((cells) => cells['Event ID'])).toEqual(rows.map(({ id }) => id));
  });

  it('writes what a row shows into the cells', async () => {
    const [restored, renamed] = await exportCsv({ q: 'type:map', sort: 'asc' });
    expect(renamed).toEqual({
      'EVE time': '2026-12-06 12:00:01.000',
      Actor: MAIN_NAME,
      'Acting as': MAIN_NAME,
      Source: 'pilot',
      Action: 'Changed map',
      Target: '',
      Changes: 'name: Old name → New name',
      Details: '',
      Kind: 'map.update',
      'Event ID': expect.stringMatching(/^\d+$/),
    });
    expect(restored).toMatchObject({ Actor: MAIN_NAME, 'Acting as': ALT_NAME });
    const [automated] = await exportCsv({ q: 'type:signature' });
    expect(automated).toMatchObject({ Source: 'automation', Actor: '', 'Acting as': '' });
  });

  it('keeps a spreadsheet from running a cell', async () => {
    const targets = (await exportCsv({ q: 'type:note', sort: 'asc' })).map((c) => c.Target);
    const feedTargets = (await feed({ q: 'type:note', sort: 'asc' })).map(
      (r) => r.targets[0]!.label,
    );
    expect(new Set(feedTargets)).toEqual(new Set(TITLES));
    expect(targets).toEqual(feedTargets.map((title) => TITLE_CELLS[title]));
  });

  it.each([',', ';', '\t'])(
    'lets no cell run where a spreadsheet splits on %j',
    async (separator) => {
      const { text } = await download({ q: 'type:note', format: 'csv' });
      const cells = splitCells(text.slice(1), separator);
      expect(cells.length).toBeGreaterThan(TITLES.length);
      expect(cells.filter((cell) => RUNS_AS_FORMULA.test(cell))).toEqual([]);
    },
  );

  it.each(['desc', 'asc'])('stops at the limit, sorted %s', async (sort) => {
    const { rows, isComplete } = await exportJson({ sort }, largeMapId);
    expect(rows).toHaveLength(LIMIT);
    expect(isComplete).toBe(false);
    const [first, last] = sort === 'desc' ? [MANY, MANY - LIMIT + 1] : [1, LIMIT];
    expect(rows[0]!.occurredAt).toBe(at(first).toISOString());
    expect(rows.at(-1)!.occurredAt).toBe(at(last).toISOString());
    expect(await exportCsv({ sort }, largeMapId)).toHaveLength(LIMIT);
  });

  it('is complete with exactly as many events as it may hold', async () => {
    const view = { from: at(1).toISOString(), to: at(LIMIT).toISOString() };
    const { rows, isComplete } = await exportJson(view, largeMapId);
    expect([rows.length, isComplete]).toEqual([LIMIT, true]);
  });

  it('names no pilot and tells of no jump while actors are hidden', async () => {
    const shown = await exportJson({});
    blackout.active = true;
    const hidden = await exportJson({});
    expect(hidden.actorsHidden).toBe(true);
    expect(hidden.rows).toHaveLength(shown.rows.length);
    for (const row of hidden.rows) expect(row).not.toHaveProperty('actor');
    const csv = await exportCsv({});
    expect(csv).toHaveLength(shown.rows.length);
    for (const cells of csv) expect(Object.keys(cells)).toEqual(NO_ACTOR_TITLES);
    for (const format of ['csv', 'json']) {
      const { text } = await download({ format });
      expect(text).not.toMatch(/Exporttest|jumps|1350000|lastAliveAt/);
    }
    // A filter on a pilot is ignored rather than answered.
    expect((await exportJson({ q: 'actor:nobody' })).rows).toHaveLength(shown.rows.length);
    expect((await exportJson({ q: 'exporttest' })).rows).toEqual([]);
  });

  it('is a file to save, which Excel reads as UTF-8', async () => {
    const day = new Date().toISOString().slice(0, 10);
    const csv = await download({ format: 'csv' });
    expect(csv.res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(csv.res.headers.get('content-disposition')).toContain(
      `attachment; filename="aperture-audit-${mapId}-${day}`,
    );
    expect(csv.text.startsWith('\uFEFF"EVE time"')).toBe(true);
    const json = await download({ format: 'json' });
    expect(json.res.headers.get('content-type')).toContain('application/json');
    expect(json.res.headers.get('content-disposition')).toMatch(/^attachment; .*\.json"$/);
  });

  it.each<Record<string, string>>([{}, { format: 'xml' }, { format: 'csv', q: 'is:flagged' }])(
    'refuses %o',
    async (params) => {
      const { res, text } = await download(params);
      expect(res.status).toBe(400);
      expect(res.headers.has('content-disposition')).toBe(false);
      expect((JSON.parse(text) as { errors: AuditQueryError[] }).errors).toHaveLength(1);
    },
  );

  it('is closed to anyone without the audit capability', async () => {
    currentSession = asSession(OUTSIDER, accounts.outsider);
    expect((await download({ format: 'csv' })).res.status).toBe(404);
    currentSession = null;
    expect((await download({ format: 'csv' })).res.status).toBe(401);
  });
});

function mkChar(id: bigint, userId: number, name: string) {
  return {
    id,
    userId,
    name,
    ownerHash: `audit-export-hash-${id}`,
    status: 'active' as const,
    corporationId: 98119001n,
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
}
