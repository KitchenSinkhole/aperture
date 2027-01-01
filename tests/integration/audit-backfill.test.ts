// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apMap,
  apMapEvent,
  apMapSystem,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { runAuditBackfill } from '@/lib/map/auditBackfill';
import { commitMapEvent } from '@/lib/map/mutations/core';
import { addSystem, updateSystem } from '@/lib/map/mutations/systems';
import type { AuditExtras } from '@/types';

/**
 * The backfill of the audit columns over events written without them.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-backfill
 */
const run = process.env.RUN_DB_TESTS === '1';

const REGION = 98079201;
const CONSTELLATION = 98079201;
const SYSTEM_A = 98079202;
const SYSTEM_B = 98079203;
const SYSTEM_C = 98079204;
const NAME_A = 'J179202';
const NAME_B = 'J179203';
const NAME_C = 'J179204';
const MAP_NAME = 'Audit Backfill Test Map';

const EMPTY = { subjectId: null, systemIds: [], changed: [], searchText: null, audit: null };
const T0 = Date.UTC(2026, 11, 1, 12);

let mapId = 0n;
let a = '';
let b = '';
let c = '';
let clock = 0;

/** Insert one event the way it was stored before the audit columns existed. */
async function seed(kind: string, body: Record<string, unknown> | null): Promise<bigint> {
  clock += 1;
  const [row] = await db
    .insert(apMapEvent)
    .values({
      mapId,
      characterId: null,
      occurredAt: new Date(T0 + clock * 1000),
      kind,
      payload: body && { kind, eventId: clock, ...body },
    })
    .returning({ id: apMapEvent.id });
  return row!.id;
}

const backfill = (batchSize?: number) => runAuditBackfill({ mapIds: [mapId], batchSize });

async function columnsOf(id: bigint) {
  const [row] = await db
    .select({
      subjectId: apMapEvent.subjectId,
      systemIds: apMapEvent.systemIds,
      changed: apMapEvent.changed,
      searchText: apMapEvent.searchText,
      audit: apMapEvent.audit,
    })
    .from(apMapEvent)
    .where(eq(apMapEvent.id, id));
  return row!;
}

const prevOf = async (id: bigint) => ((await columnsOf(id)).audit as AuditExtras | null)?.prev;

/** Every event with its row version, which changes on any write to the row. */
function versions() {
  return db
    .select({ id: apMapEvent.id, version: sql<string>`${apMapEvent}.xmin::text` })
    .from(apMapEvent)
    .where(eq(apMapEvent.mapId, mapId))
    .orderBy(asc(apMapEvent.id));
}

function originals() {
  return db
    .select({
      id: apMapEvent.id,
      characterId: apMapEvent.characterId,
      occurredAt: sql<string>`${apMapEvent.occurredAt}::text`,
      kind: apMapEvent.kind,
      payload: apMapEvent.payload,
    })
    .from(apMapEvent)
    .where(eq(apMapEvent.mapId, mapId))
    .orderBy(asc(apMapEvent.id));
}

const SYSTEM_BODY = {
  alias: null,
  tag: 'B1',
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
const CONNECTION_BODY = {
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
  createdAt: '2026-12-01T12:00:00.000Z',
};
const SIGNATURE_BODY = {
  mapConnectionId: null,
  groupKey: null,
  classKind: null,
  activityOverride: null,
  typeId: null,
  eolStage: 'none',
  wormholeCode: null,
  name: null,
  description: null,
  expiresAt: '2026-12-04T12:00:00.000Z',
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
};
const EDITOR = {
  lastEditedByCharacterId: null,
  lastEditedByName: null,
  updatedAt: '2026-12-01T12:00:00.000Z',
};
const NOTE_BODY = {
  ...EDITOR,
  content: null,
  severity: 'neutral',
  locked: false,
  positionX: 0,
  positionY: 0,
  createdByCharacterId: null,
  createdByName: null,
  createdAt: '2026-12-01T12:00:00.000Z',
};

describe.skipIf(!run)('audit backfill (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Backfill Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Backfill Const' });
    await db.insert(universeSystem).values([
      { id: SYSTEM_A, constellationId: CONSTELLATION, name: NAME_A, security: 'C4' },
      { id: SYSTEM_B, constellationId: CONSTELLATION, name: NAME_B, security: 'C5' },
      { id: SYSTEM_C, constellationId: CONSTELLATION, name: NAME_C, security: 'C5' },
    ]);
  });

  beforeEach(async () => {
    clock = 0;
    const [map] = await db
      .insert(apMap)
      .values({ name: MAP_NAME, scope: 'all', type: 'private' })
      .returning({ id: apMap.id });
    mapId = map!.id;
    const systems = await db
      .insert(apMapSystem)
      .values([SYSTEM_A, SYSTEM_B, SYSTEM_C].map((systemId) => ({ mapId, systemId, visible: true })))
      .returning({ id: apMapSystem.id });
    [a, b, c] = systems.map((s) => s.id.toString()) as [string, string, string];
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('fills the columns and folds previous values from each subject’s history', async () => {
    const added = await seed('system.added', { ...SYSTEM_BODY, id: a, systemId: SYSTEM_A, name: NAME_A });
    const tagged = await seed('system.updated', { id: a, tag: 'C2' });
    const created = await seed('connection.create', {
      ...CONNECTION_BODY,
      id: '501',
      source: a,
      target: b,
    });
    const massed = await seed('connection.update', {
      id: '501',
      source: a,
      target: b,
      massStatus: 'critical',
      targetBubbled: true,
    });
    const scanned = await seed('signature.create', {
      ...SIGNATURE_BODY,
      id: '601',
      mapSystemId: a,
      sigId: 'BKF-001',
      mapConnectionId: '501',
      leadsToMapSystemId: b,
    });
    const typed = await seed('signature.update', {
      id: '601',
      mapSystemId: a,
      sigId: 'BKF-001',
      typeId: 30673,
      wormholeCode: 'O477',
      name: null,
    });
    const relinked = await seed('signature.update', {
      id: '601',
      mapSystemId: a,
      sigId: 'BKF-001',
      mapConnectionId: '502',
      leadsToMapSystemId: c,
    });
    const deleted = await seed('signature.delete', { id: '601', mapSystemId: a, sigId: 'BKF-001' });

    // A batch smaller than the history, so previous values carry across batches.
    const totals = await backfill(3);
    expect(totals).toEqual({ scanned: 8, updated: 8, rejected: {} });

    expect(await columnsOf(added)).toEqual({
      subjectId: BigInt(a),
      systemIds: [BigInt(a)],
      changed: [],
      searchText: `added system ${NAME_A.toLowerCase()} c4b1`,
      audit: { tags: { [a]: 'B1' } },
    });
    expect(await columnsOf(tagged)).toEqual({
      subjectId: BigInt(a),
      systemIds: [BigInt(a)],
      changed: ['tag'],
      searchText: `changed system ${NAME_A.toLowerCase()} c4c2 tag c4b1 c4c2`,
      audit: { prev: { tag: 'B1' }, tags: { [a]: 'C2' } },
    });
    expect(await columnsOf(created)).toMatchObject({
      subjectId: 501n,
      systemIds: [BigInt(a), BigInt(b)],
      audit: { tags: { [a]: 'C2' } },
    });
    const massRow = await columnsOf(massed);
    expect(massRow).toMatchObject({
      subjectId: 501n,
      changed: ['mass', 'bubble'],
      audit: { prev: { mass: 'fresh', bubble: { target: false } } },
    });
    expect(massRow.searchText).toContain('mass fresh critical');
    expect(await columnsOf(scanned)).toMatchObject({
      subjectId: 601n,
      systemIds: [BigInt(a), BigInt(b)],
    });
    expect(await columnsOf(typed)).toMatchObject({
      changed: ['type'],
      audit: { prev: { type: null, name: null } },
    });
    // The end it used to lead to is searchable too.
    const relinkRow = await columnsOf(relinked);
    expect(relinkRow).toMatchObject({
      systemIds: [BigInt(a), BigInt(c), BigInt(b)],
      changed: ['leads_to'],
      audit: { prev: { leads_to: b } },
    });
    expect(relinkRow.searchText).toContain(NAME_B.toLowerCase());
    expect((await columnsOf(deleted)).searchText).toContain('bkf-001');
  });

  it('records no previous value that earlier events do not determine', async () => {
    const orphan = await seed('connection.update', {
      id: '511',
      source: a,
      target: b,
      massStatus: 'reduced',
    });
    const next = await seed('connection.update', {
      id: '511',
      source: a,
      target: b,
      massStatus: 'critical',
      isRolling: true,
    });
    // Written before bubbles existed, so it does not say the ends were clear.
    const old: Record<string, unknown> = { ...CONNECTION_BODY, id: '512', source: a, target: b };
    delete old.sourceBubbled;
    delete old.targetBubbled;
    const oldCreate = await seed('connection.create', old);
    const bubbled = await seed('connection.update', {
      id: '512',
      source: a,
      target: b,
      sourceBubbled: true,
      isStatic: true,
    });
    // A type with no wormhole code is unknown, not empty.
    await seed('signature.create', {
      ...SIGNATURE_BODY,
      id: '611',
      mapSystemId: a,
      sigId: 'BKF-011',
      typeId: 99999999,
    });
    const typed = await seed('signature.update', {
      id: '611',
      mapSystemId: a,
      sigId: 'BKF-011',
      typeId: 30673,
      wormholeCode: 'O477',
    });

    expect((await backfill()).rejected).toEqual({});

    expect(await columnsOf(orphan)).toMatchObject({
      subjectId: 511n,
      changed: ['mass'],
      audit: null,
    });
    expect((await columnsOf(orphan)).searchText).toContain('reduced');
    expect(await prevOf(next)).toEqual({ mass: 'reduced' });
    expect((await columnsOf(oldCreate)).searchText).toContain(NAME_A.toLowerCase());
    expect(await prevOf(bubbled)).toEqual({ static: false });
    expect(await columnsOf(typed)).toMatchObject({ changed: ['type'], audit: null });
  });

  it('does not know the intel note after an add that leaves it out', async () => {
    const withoutIntel: Record<string, unknown> = { ...SYSTEM_BODY };
    delete withoutIntel.intelNotes;
    const system = { id: a, systemId: SYSTEM_A, name: NAME_A };
    await seed('system.updated', { id: a, intelNotes: 'Old note', tag: 'A1' });
    await seed('system.added', { ...withoutIntel, ...system });
    const edit = await seed('system.updated', { id: a, intelNotes: 'Third', tag: 'C2' });
    await seed('system.added', { ...SYSTEM_BODY, ...system, intelNotes: 'Fourth' });
    const next = await seed('system.updated', { id: a, intelNotes: 'Fifth' });
    await backfill();
    const editRow = await columnsOf(edit);
    expect(editRow).toMatchObject({ changed: ['tag', 'intel'] });
    expect((editRow.audit as AuditExtras).prev).toEqual({ tag: 'B1' });
    expect(editRow.searchText).not.toContain('old note');
    expect(await prevOf(next)).toEqual({ intel: 'Fourth' });
  });

  it('takes a signature’s state from an update’s snapshot without reporting it as the edit', async () => {
    const snapshot = {
      ...SIGNATURE_BODY,
      id: '621',
      mapSystemId: a,
      sigId: 'BKF-021',
      groupKey: 'gas',
      name: 'Barren Perimeter Reservoir',
    };
    const first = await seed('signature.update', {
      id: '621',
      mapSystemId: a,
      sigId: 'BKF-021',
      name: snapshot.name,
      snapshot,
    });
    const second = await seed('signature.update', {
      id: '621',
      mapSystemId: a,
      sigId: 'BKF-021',
      groupKey: 'ore',
    });
    await backfill();
    expect(await columnsOf(first)).toMatchObject({ changed: ['name'], audit: null });
    expect(await prevOf(second)).toEqual({ group: 'gas' });
  });

  it('records a previous note title only where the title really changed', async () => {
    await seed('note.created', { ...NOTE_BODY, id: '701', title: 'New note' });
    const body = await seed('note.updated', {
      ...EDITOR,
      id: '701',
      title: 'New note',
      content: 'Hold the static',
    });
    const renamed = await seed('note.updated', { ...EDITOR, id: '701', title: 'Rules' });
    const locked = await seed('note.updated', { ...EDITOR, id: '701', title: 'Rules', locked: true });
    await backfill();
    expect(await columnsOf(body)).toMatchObject({
      changed: ['body'],
      audit: { prev: { body: null } },
    });
    expect(await columnsOf(renamed)).toMatchObject({
      subjectId: 701n,
      changed: ['title'],
      audit: { prev: { title: 'New note' } },
    });
    expect(await columnsOf(locked)).toMatchObject({
      changed: ['locked'],
      audit: { prev: { locked: false } },
    });
  });

  it('lists only the settings that changed, and never claims an old abyssal toggle', async () => {
    await seed('map.create', { id: mapId.toString(), name: 'Old', scope: 'all', type: 'corp' });
    const settings = { deleteEolConnections: false, trackAbyssalJumps: true };
    await seed('map.update', { id: mapId.toString(), ...settings });
    const saved = await seed('map.update', {
      id: mapId.toString(),
      name: 'New',
      ...settings,
      deleteEolConnections: true,
    });
    await backfill();
    expect(await columnsOf(saved)).toMatchObject({
      subjectId: null,
      changed: ['name', 'settings'],
      audit: { prev: { name: 'Old', settings: { deleteEolConnections: false } } },
    });
  });

  it('gives an unreadable payload kind-only text and distrusts what it may have changed', async () => {
    await seed('connection.create', { ...CONNECTION_BODY, id: '521', source: a, target: b });
    const broken = await seed('connection.update', { id: '521', massStatus: 'verge' });
    const after = await seed('connection.update', {
      id: '521',
      source: a,
      target: b,
      massStatus: 'critical',
    });
    const missing = await seed('map.update', null);

    const totals = await backfill();
    expect(totals.rejected).toEqual({ 'connection.update': 1, 'map.update': 1 });
    expect(await columnsOf(broken)).toEqual({ ...EMPTY, searchText: 'connection.update' });
    expect(await columnsOf(missing)).toEqual({ ...EMPTY, searchText: 'map.update' });
    expect(await columnsOf(after)).toMatchObject({ changed: ['mass'], audit: null });
    expect((await backfill()).updated).toBe(0);
  });

  it('never reads drags, and ignores a null rally carried by an edit', async () => {
    await seed('system.added', { ...SYSTEM_BODY, id: a, systemId: SYSTEM_A, name: NAME_A });
    const drags = [
      await seed('system.updated', { id: a, positionX: 5, positionY: 5 }),
      await seed('system.updated', { id: a, positionX: 6, positionY: 6, rallyAt: null }),
      await seed('note.updated', { ...EDITOR, id: '711', title: 'N', positionX: 1, positionY: 1 }),
    ];
    const edit = await seed('system.updated', { id: a, alias: 'Home', rallyAt: null });
    const rally = await seed('system.updated', { id: a, rallyAt: '2026-12-01T12:30:00.000Z' });

    expect(await backfill()).toEqual({ scanned: 3, updated: 3, rejected: {} });
    for (const drag of drags) expect(await columnsOf(drag)).toEqual(EMPTY);
    expect(await columnsOf(edit)).toMatchObject({
      changed: ['alias'],
      audit: { prev: { alias: null } },
    });
    expect(await columnsOf(rally)).toMatchObject({
      changed: ['rally'],
      audit: { prev: { rally: null } },
    });
  });

  it('keeps a rally known across an old edit that carries a null one', async () => {
    const rallyAt = '2026-06-01T10:00:00.000Z';
    await seed('system.updated', { id: a, rallyAt });
    const edit = await seed('system.updated', { id: a, tag: 'C2', rallyAt: null });
    const cleared = await seed('system.updated', { id: a, rallyAt: null });
    const reset = await seed('system.updated', { id: a, rallyAt: '2026-06-01T11:00:00.000Z' });
    await backfill();
    expect(await columnsOf(edit)).toMatchObject({
      changed: ['tag'],
      audit: { tags: { [a]: 'C2' } },
    });
    const clearedRow = await columnsOf(cleared);
    expect(clearedRow).toMatchObject({ changed: ['rally'], audit: { prev: { rally: rallyAt } } });
    expect(clearedRow.searchText).toContain('rally on off');
    expect(await prevOf(reset)).toEqual({ rally: null });
  });

  it('reads a rally set beside another field or a position as an edit', async () => {
    const [first, second, third] = [1, 2, 3].map((day) => `2026-06-0${day}T00:00:00.000Z`);
    await seed('system.updated', { id: a, rallyAt: null });
    const withAlias = await seed('system.updated', { id: a, alias: 'third', rallyAt: first });
    const moved = await seed('system.updated', { id: a, positionX: 5, positionY: 5, rallyAt: second });
    const alone = await seed('system.updated', { id: a, rallyAt: third });

    expect(await backfill()).toEqual({ scanned: 4, updated: 4, rejected: {} });
    expect(await columnsOf(withAlias)).toMatchObject({
      changed: ['alias', 'rally'],
      audit: { prev: { rally: null } },
    });
    expect(await columnsOf(moved)).toMatchObject({
      changed: ['rally'],
      audit: { prev: { rally: first } },
    });
    expect(await prevOf(alone)).toEqual({ rally: second });
  });

  it('pages through events that share one instant, or differ below a millisecond', async () => {
    const ids: bigint[] = [];
    for (let i = 0; i < 5; i += 1) ids.push(await seed('system.removed', { id: a }));
    await db.execute(sql`
      UPDATE ap_map_event
      SET occurred_at = '2026-12-01 12:00:00.123456+00'::timestamptz
        + (CASE WHEN id > ${ids[2]!} THEN 1 ELSE 0 END) * interval '1 microsecond'
      WHERE map_id = ${mapId}
    `);
    expect(await backfill(2)).toEqual({ scanned: 5, updated: 5, rejected: {} });
    for (const id of ids) expect((await columnsOf(id)).subjectId).toBe(BigInt(a));
  });

  it('gives events the tag their systems had then, and keeps one recorded with them', async () => {
    const connection = { id: '541', source: a, target: b };
    await seed('system.added', { ...SYSTEM_BODY, id: a, systemId: SYSTEM_A, name: NAME_A });
    const drawn = await seed('connection.create', { ...CONNECTION_BODY, ...connection });
    await seed('system.updated', { id: a, tag: null });
    const untagged = await seed('connection.update', { ...connection, massStatus: 'reduced' });
    await seed('system.updated', { id: b, tag: 'Static' });
    const edited = await seed('connection.update', { ...connection, massStatus: 'critical' });
    await db
      .update(apMapEvent)
      .set({ audit: { tags: { [a]: 'Z' } } })
      .where(eq(apMapEvent.id, edited));
    const removed = await seed('system.removed', { id: b });
    await backfill();

    const tagsOf = async (id: bigint) => ((await columnsOf(id)).audit as AuditExtras | null)?.tags;
    expect(await tagsOf(drawn)).toEqual({ [a]: 'B1' });
    expect(await tagsOf(untagged)).toBeUndefined();
    expect(await tagsOf(edited)).toEqual({ [a]: 'Z' });
    expect((await columnsOf(edited)).audit).toMatchObject({ prev: { mass: 'reduced' } });
    expect(await tagsOf(removed)).toEqual({ [b]: 'Static' });
    expect((await columnsOf(removed)).searchText).toContain('c5 static');
    expect((await backfill()).updated).toBe(0);
  });

  it('changes nothing on a second run, and never the event itself', async () => {
    await seed('system.added', { ...SYSTEM_BODY, id: a, systemId: SYSTEM_A, name: NAME_A });
    await seed('system.updated', { id: a, status: 'hostile' });
    await seed('system.updated', { id: a, positionX: 5, positionY: 5 });
    await seed('connection.update', { id: '531', massStatus: 'verge' });
    const before = await originals();

    expect((await backfill()).updated).toBe(3);
    const filled = await versions();
    expect(await backfill()).toMatchObject({ scanned: 3, updated: 0 });
    expect(await versions()).toEqual(filled);
    expect(await originals()).toEqual(before);
  });

  it('leaves events committed with their columns alone', async () => {
    const added = await addSystem({ mapId, systemId: SYSTEM_A, characterId: null });
    if (!added.ok) throw new Error(added.error);
    for (const patch of [{ alias: 'One' }, { alias: 'Two', tag: 'Q' }, { positionX: 3, positionY: 3 }]) {
      const result = await updateSystem({ mapId, mapSystemId: BigInt(a), characterId: null, patch });
      if (!result.ok) throw new Error(result.error);
    }
    const jumps = [{ c: '9', s: 587, m: 1_200_000, t: '2026-12-01T12:00:00.000Z' }];
    const dead = await commitMapEvent({
      mapId,
      characterId: null,
      kind: 'connection.delete',
      mutate: async (_tx, _eventId, audit) => {
        audit.jumps = jumps;
        return { id: '541', source: a, target: b };
      },
    });
    if (!dead.ok) throw new Error(dead.error);
    const before = await versions();
    expect((await backfill()).updated).toBe(0);
    expect(await versions()).toEqual(before);

    // Refilling a row keeps its jumps.
    await db
      .update(apMapEvent)
      .set({ searchText: null })
      .where(eq(apMapEvent.id, BigInt(dead.eventId)));
    expect((await backfill()).updated).toBe(1);
    expect(await columnsOf(BigInt(dead.eventId))).toMatchObject({
      subjectId: 541n,
      audit: { jumps },
    });
  });

  it('reports running totals after every batch', async () => {
    for (let i = 0; i < 5; i += 1) await seed('system.removed', { id: a });
    const scanned: number[] = [];
    await runAuditBackfill({
      mapIds: [mapId],
      batchSize: 2,
      onProgress: ({ totals }) => scanned.push(totals.scanned),
    });
    expect(scanned).toEqual([2, 4, 5]);
  });
});

async function cleanup() {
  const maps = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, MAP_NAME));
  const mapIds = maps.map((m) => m.id);
  if (mapIds.length > 0) {
    await db.delete(apMapEvent).where(inArray(apMapEvent.mapId, mapIds));
    await db.delete(apMapSystem).where(inArray(apMapSystem.mapId, mapIds));
    await db.delete(apMap).where(inArray(apMap.id, mapIds));
  }
  await db
    .delete(universeSystem)
    .where(inArray(universeSystem.id, [SYSTEM_A, SYSTEM_B, SYSTEM_C]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
