// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { foldJumpOntoMap } from '@/lib/jobs/locationCommit';
import { describeAuditEvent } from '@/lib/map/auditDescribe';
import { tagOnConnect } from '@/lib/map/ensureTopology';
import type { MapEventKind, MapEventPayload } from '@/lib/realtime/protocol';
import type { AuditExtras } from '@/types';

/**
 * `audit.prev` on the update events committed outside the mutation wrappers: the
 * map settings action and the two auto-tag sites. The auto-EOL cron is covered in
 * `jobs/auto-eol.test.ts`.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-prev-sites
 */
const run = process.env.RUN_DB_TESTS === '1';

const OWNER = 98090001n;
const REGION = 98090001;
const CONSTELLATION = 98090001;
const HOME = 98090002;
const CHILD_A = 98090003;
const CHILD_B = 98090004;
const CHILD_C = 98090005;
const MAP_NAME = 'Audit Prev Sites Map';

vi.mock('@/lib/session', () => ({
  requireSession: async () => ({ characterId: OWNER.toString(), userId: 0 }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// Lets a test act between the moment a tag is computed and its commit.
const hooks = vi.hoisted(() => ({ beforeTagCommit: null as (() => Promise<unknown>) | null }));
vi.mock('@/lib/tagging/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/tagging/service')>();
  return {
    ...actual,
    assignTagOnConnect: async (...args: Parameters<typeof actual.assignTagOnConnect>) => {
      const tagged = await actual.assignTagOnConnect(...args);
      await hooks.beforeTagCommit?.();
      return tagged;
    },
  };
});

const { updateMapSettingsAction } = await import('@/app/(app)/actions/map');

type SettingsPatch = Omit<Parameters<typeof updateMapSettingsAction>[0], 'mapId'>;

let userId = 0;
let mapId = 0n;
const placed = new Map<number, bigint>();

async function lastEvent(kind: MapEventKind) {
  const [row] = await db
    .select({
      id: apMapEvent.id,
      occurredAt: apMapEvent.occurredAt,
      payload: apMapEvent.payload,
      changed: apMapEvent.changed,
      searchText: apMapEvent.searchText,
      audit: apMapEvent.audit,
    })
    .from(apMapEvent)
    .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.kind, kind)))
    .orderBy(desc(apMapEvent.id))
    .limit(1);
  const audit = row!.audit as AuditExtras | null;
  const descriptor = describeAuditEvent({
    payload: row!.payload as MapEventPayload,
    occurredAt: row!.occurredAt,
    prev: audit?.prev,
    names: { systems: new Map() },
  });
  return {
    ...row!,
    audit,
    rendered: descriptor!.changes.map(({ label, from, to }) => ({ label, from, to })),
  };
}

async function save(patch: SettingsPatch) {
  const result = await updateMapSettingsAction({ mapId: mapId.toString(), ...patch });
  if (!result.ok) throw new Error(result.error);
  const event = await lastEvent('map.update');
  expect(event.id).toBe(BigInt(result.eventId));
  return event;
}

describe.skipIf(!run)('audit.prev outside the mutation wrappers (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    const [user] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = user!.id;
    await db
      .insert(apCharacter)
      .values({ id: OWNER, userId, name: 'Prev Sites Owner', ownerHash: `hash-${OWNER}` });

    await db.insert(universeRegion).values({ id: REGION, name: 'Prev Sites Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Prev Sites Const' });
    await db.insert(universeSystem).values(
      [HOME, CHILD_A, CHILD_B, CHILD_C].map((id) => ({
        id,
        constellationId: CONSTELLATION,
        name: `J${id}`,
        security: 'C4',
      })),
    );

    const [map] = await db
      .insert(apMap)
      .values({ name: MAP_NAME, scope: 'all', type: 'private', ownerCharacterId: OWNER })
      .returning({ id: apMap.id });
    mapId = map!.id;
    for (const systemId of [HOME, CHILD_A, CHILD_B, CHILD_C]) {
      const [row] = await db
        .insert(apMapSystem)
        .values({ mapId, systemId, visible: true })
        .returning({ id: apMapSystem.id });
      placed.set(systemId, row!.id);
    }
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('records the name and every submitted toggle, and lists only the real changes', async () => {
    const row = await save({
      name: 'Prev Sites Renamed',
      deleteExpiredConnections: true,
      deleteEolConnections: true,
      autoEolConnections: true,
      trackAbyssalJumps: false,
    });
    expect(row.audit).toEqual({
      prev: {
        name: MAP_NAME,
        settings: {
          deleteExpiredConnections: true,
          deleteEolConnections: true,
          autoEolConnections: false,
          trackAbyssalJumps: false,
        },
      },
    });
    expect(new Set(row.changed)).toEqual(new Set(['name', 'settings']));
    expect(row.rendered).toEqual([
      { label: 'name', from: MAP_NAME, to: 'Prev Sites Renamed' },
      { label: expect.stringMatching(/eol/i), from: 'off', to: 'on' },
    ]);
    expect(row.searchText).toContain(MAP_NAME.toLowerCase());
    expect(JSON.stringify(row.payload)).not.toContain(MAP_NAME);
  });

  it('records only what a save submits', async () => {
    const toggle = await save({ autoEolConnections: false });
    expect(toggle.audit).toEqual({ prev: { settings: { autoEolConnections: true } } });
    expect(toggle.rendered).toEqual([
      { label: expect.stringMatching(/eol/i), from: 'on', to: 'off' },
    ]);

    const renamed = await save({ name: MAP_NAME });
    expect(renamed.audit).toEqual({ prev: { name: 'Prev Sites Renamed' } });

    const resubmitted = await save({ name: MAP_NAME, autoEolConnections: false });
    expect(resubmitted.changed).toEqual([]);

    const tagging = await save({
      tagScheme: '0121',
      homeMapSystemId: placed.get(HOME)!.toString(),
    });
    expect(tagging.audit).toBeNull();
  });

  it('carries the Home on the event only when a save really changes it', async () => {
    const home = placed.get(HOME)!.toString();
    const resubmitted = await save({ tagScheme: '0121', homeMapSystemId: home });
    expect(resubmitted.payload).not.toHaveProperty('homeMapSystemId');

    const cleared = await save({ homeMapSystemId: null });
    expect(cleared.payload).toMatchObject({ homeMapSystemId: null });

    const set = await save({ homeMapSystemId: home });
    expect(set.payload).toMatchObject({ homeMapSystemId: home });
  });

  it('records an empty previous tag when a jump tags the system it reached', async () => {
    const fold = await foldJumpOntoMap({
      mapId,
      characterId: OWNER,
      fromSystemId: HOME,
      toSystemId: CHILD_A,
      addNewSystems: false,
      scope: 'wh',
    });
    expect(fold.connectionCreated).toBe(true);
    const row = await lastEvent('system.updated');
    expect(row.payload).toMatchObject({ id: placed.get(CHILD_A)!.toString() });
    expect(row.audit).toMatchObject({ prev: { tag: null } });
    expect(row.rendered).toEqual([{ label: 'tag', from: '—', to: expect.any(String) }]);
  });

  it('records an empty previous tag when a new connection tags its far end', async () => {
    const payloads: MapEventPayload[] = [];
    await tagOnConnect(mapId, placed.get(HOME)!, placed.get(CHILD_B)!, OWNER, payloads);
    expect(payloads).toHaveLength(1);
    const row = await lastEvent('system.updated');
    expect(row.id).toBe(BigInt(payloads[0]!.eventId));
    expect(row.audit).toMatchObject({ prev: { tag: null } });
    expect(payloads[0]).toEqual({
      kind: 'system.updated',
      eventId: Number(row.id),
      id: placed.get(CHILD_B)!.toString(),
      tag: expect.any(String),
    });
  });

  it('records a tag typed after the automatic one was computed', async () => {
    const childC = placed.get(CHILD_C)!;
    const type = (tag: string | null) => async () => {
      await db.update(apMapSystem).set({ tag }).where(eq(apMapSystem.id, childC));
    };
    try {
      hooks.beforeTagCommit = type('typed 1');
      await tagOnConnect(mapId, placed.get(HOME)!, childC, OWNER, []);
      expect((await lastEvent('system.updated')).audit).toMatchObject({ prev: { tag: 'typed 1' } });

      await type(null)();
      hooks.beforeTagCommit = type('typed 2');
      await foldJumpOntoMap({
        mapId,
        characterId: OWNER,
        fromSystemId: HOME,
        toSystemId: CHILD_C,
        addNewSystems: false,
        scope: 'wh',
      });
      expect((await lastEvent('system.updated')).audit).toMatchObject({ prev: { tag: 'typed 2' } });
    } finally {
      hooks.beforeTagCommit = null;
    }
  });
});

async function cleanup() {
  await db.execute(sql`
    DELETE FROM ap_map_event WHERE map_id IN (
      SELECT id FROM ap_map WHERE owner_character_id = ${OWNER}
    )
  `);
  await db.delete(apMap).where(eq(apMap.ownerCharacterId, OWNER));
  await db.delete(apCharacter).where(eq(apCharacter.id, OWNER));
  if (userId) await db.delete(apUser).where(eq(apUser.id, userId));
  await db
    .delete(universeSystem)
    .where(inArray(universeSystem.id, [HOME, CHILD_A, CHILD_B, CHILD_C]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
