// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, inArray } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apMap,
  apMapEvent,
  apMapSystem,
  universeCategory,
  universeConstellation,
  universeGroup,
  universeRegion,
  universeSystem,
  universeType,
  universeWormhole,
} from '@/db/schema';
import { env } from '@/lib/env';
import { describeAuditEvent } from '@/lib/map/auditDescribe';
import { createConnection, updateConnection } from '@/lib/map/mutations/connections';
import type { ActionResult } from '@/lib/map/mutations/core';
import { createNote, updateNote, type UpdateNotePatch } from '@/lib/map/mutations/notes';
import {
  createSignature,
  updateSignature,
  type UpdateSignaturePatch,
} from '@/lib/map/mutations/signatures';
import { addSystem, updateSystem, type UpdateSystemPatch } from '@/lib/map/mutations/systems';
import type { MapEventPayload } from '@/lib/realtime/protocol';
import type { AuditExtras } from '@/types';

/**
 * The previous values the mutation wrappers record in `audit.prev`, and what the
 * audit columns and the descriptor make of them.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-prev
 */
const run = process.env.RUN_DB_TESTS === '1';

const REGION = 98080001;
const CONSTELLATION = 98080001;
const SYSTEM_A = 98080002;
const SYSTEM_B = 98080003;
const SYSTEM_C = 98080004;
const NAME_A = 'J180002';
const NAME_B = 'J180003';
const NAME_C = 'J180004';
const CATEGORY = 98080001;
const GROUP = 98080001;
const HOLE_TYPE = 98080010;
const HOLE_CODE = 'Q980';
const UNCODED_TYPE = 98080011;
const MAP_NAME = 'Audit Prev Test Map';

let mapId = 0n;
let systemA = 0n;
let systemB = 0n;
let systemC = 0n;
let connectionAB = 0n;
let connectionAC = 0n;
let sigCounter = 0;

function committed(result: ActionResult<MapEventPayload>): MapEventPayload {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

function idOf(payload: MapEventPayload): bigint {
  if (!('id' in payload)) throw new Error(`${payload.kind} carries no id`);
  return BigInt(payload.id);
}

async function stored(payload: MapEventPayload) {
  const [row] = await db
    .select({
      occurredAt: apMapEvent.occurredAt,
      payload: apMapEvent.payload,
      systemIds: apMapEvent.systemIds,
      changed: apMapEvent.changed,
      searchText: apMapEvent.searchText,
      audit: apMapEvent.audit,
    })
    .from(apMapEvent)
    .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.id, BigInt(payload.eventId))));
  return { ...row!, audit: row!.audit as AuditExtras | null };
}

/** `from` and `to` by field key, rendered from the stored row alone. */
function rendered(row: Awaited<ReturnType<typeof stored>>) {
  const descriptor = describeAuditEvent({
    payload: row.payload as MapEventPayload,
    occurredAt: row.occurredAt,
    prev: row.audit?.prev,
    names: {
      systems: new Map([
        [systemA.toString(), { name: NAME_A, security: null }],
        [systemB.toString(), { name: NAME_B, security: null }],
        [systemC.toString(), { name: NAME_C, security: null }],
      ]),
    },
  });
  return descriptor!.changes.map(({ key, from, to }) => ({ key, from, to }));
}

async function editSystem(patch: UpdateSystemPatch) {
  return stored(
    committed(await updateSystem({ mapId, mapSystemId: systemA, characterId: null, patch })),
  );
}

async function newSignature(fields: { mapConnectionId?: bigint; typeId?: number } = {}) {
  sigCounter += 1;
  return idOf(
    committed(
      await createSignature({
        mapId,
        mapSystemId: systemA,
        characterId: null,
        sigId: `PRV-${String(sigCounter).padStart(3, '0')}`,
        groupKey: 'wormhole',
        expiresAt: new Date('2099-01-01T00:00:00Z'),
        ...fields,
      }),
    ),
  );
}

async function editSignature(signatureId: bigint, patch: UpdateSignaturePatch) {
  return stored(committed(await updateSignature({ mapId, signatureId, characterId: null, patch })));
}

describe.skipIf(!run)('audit.prev on update events (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Prev Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Prev Const' });
    await db.insert(universeSystem).values(
      [
        { id: SYSTEM_A, name: NAME_A },
        { id: SYSTEM_B, name: NAME_B },
        { id: SYSTEM_C, name: NAME_C },
      ].map((system) => ({ ...system, constellationId: CONSTELLATION, security: 'C4' })),
    );
    await db.insert(universeCategory).values({ id: CATEGORY, name: 'Audit Prev Cat' });
    await db.insert(universeGroup).values({ id: GROUP, categoryId: CATEGORY, name: 'Audit Prev Grp' });
    await db.insert(universeType).values([
      { id: HOLE_TYPE, groupId: GROUP, name: `Wormhole ${HOLE_CODE}` },
      { id: UNCODED_TYPE, groupId: GROUP, name: 'Not a wormhole' },
    ]);
    await db.insert(universeWormhole).values({ typeId: HOLE_TYPE, name: HOLE_CODE });

    const [m] = await db
      .insert(apMap)
      .values({ name: MAP_NAME, scope: 'all', type: 'private' })
      .returning({ id: apMap.id });
    mapId = m!.id;
    const place = async (systemId: number) =>
      idOf(committed(await addSystem({ mapId, systemId, characterId: null })));
    systemA = await place(SYSTEM_A);
    systemB = await place(SYSTEM_B);
    systemC = await place(SYSTEM_C);
    const link = async (targetMapSystemId: bigint) =>
      idOf(
        committed(
          await createConnection({
            mapId,
            characterId: null,
            sourceMapSystemId: systemA,
            targetMapSystemId,
            scope: 'wh',
          }),
        ),
      );
    connectionAB = await link(systemB);
    connectionAC = await link(systemC);
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('records a system field, and an old alias stays searchable', async () => {
    const first = await editSystem({ alias: 'Old Haunt' });
    expect(first.audit).toEqual({ prev: { alias: null } });
    expect(rendered(first)).toEqual([{ key: 'alias', from: '—', to: 'Old Haunt' }]);

    const second = await editSystem({ alias: 'New Digs' });
    expect(second.audit).toEqual({ prev: { alias: 'Old Haunt' } });
    expect(rendered(second)).toEqual([{ key: 'alias', from: 'Old Haunt', to: 'New Digs' }]);
    expect(second.searchText).toContain('old haunt');
    expect(second.searchText).toContain('new digs');
  });

  it('records every system field under its canonical key', async () => {
    const rallyAt = new Date('2026-06-01T12:00:00.000Z');
    await editSystem({
      tag: 'A1',
      status: 'hostile',
      intelNotes: 'camped',
      locked: true,
      rallyAt,
    });
    const row = await editSystem({
      tag: null,
      status: 'friendly',
      intelNotes: null,
      locked: false,
      rallyAt: null,
    });
    expect(row.audit).toEqual({
      prev: {
        tag: 'A1',
        status: 'hostile',
        intel: 'camped',
        locked: true,
        rally: rallyAt.toISOString(),
      },
    });
  });

  it('records connection fields, with a bubble only for the end that was edited', async () => {
    const edit = async (patch: Parameters<typeof updateConnection>[0]['patch']) =>
      stored(
        committed(
          await updateConnection({ mapId, connectionId: connectionAB, characterId: null, patch }),
        ),
      );
    const mass = await edit({ massStatus: 'critical' });
    expect(mass.audit).toEqual({ prev: { mass: 'fresh' } });
    expect(rendered(mass)).toEqual([{ key: 'mass', from: 'fresh', to: 'critical' }]);
    expect(mass.searchText).toContain('fresh');

    const rest = await edit({
      jumpMassClass: 'l',
      eolStage: 'eol',
      isRolling: true,
      preserveMass: true,
      isStatic: true,
      targetBubbled: true,
    });
    expect(rest.audit).toEqual({
      prev: {
        size: null,
        eol: 'none',
        rolling: false,
        preserve_mass: false,
        static: false,
        bubble: { target: false },
      },
    });
    expect((await edit({ eolStage: 'critical' })).audit).toEqual({ prev: { eol: 'eol' } });
  });

  it('records signature fields under their canonical keys', async () => {
    const signatureId = await newSignature({ typeId: HOLE_TYPE });
    const row = await editSignature(signatureId, {
      groupKey: 'gas',
      typeId: null,
      name: 'Barren Perimeter Reservoir',
      description: 'ninja it',
      eolStage: 'eol',
      expiresAt: new Date('2099-02-02T00:00:00Z'),
    });
    expect(row.audit).toEqual({
      prev: {
        group: 'wormhole',
        type: HOLE_CODE,
        name: null,
        notes: null,
        eol: 'none',
        lifetime: '2099-01-01T00:00:00.000Z',
      },
    });
  });

  it('covers the far end a signature was relinked or unlinked from', async () => {
    const signatureId = await newSignature({ mapConnectionId: connectionAB });
    // The payload of a relink names only the new end.
    const relinked = await editSignature(signatureId, { mapConnectionId: connectionAC });
    expect(relinked.audit).toEqual({ prev: { leads_to: systemB.toString() } });
    expect(new Set(relinked.systemIds)).toEqual(new Set([systemA, systemB, systemC]));
    expect(relinked.searchText).toContain(NAME_B.toLowerCase());
    expect(rendered(relinked)).toEqual([
      { key: 'leads_to', from: NAME_B, to: NAME_C },
    ]);

    const unlinked = await editSignature(signatureId, { mapConnectionId: null });
    expect(unlinked.audit).toEqual({ prev: { leads_to: systemC.toString() } });
    expect(new Set(unlinked.systemIds)).toEqual(new Set([systemA, systemC]));
    expect(unlinked.searchText).toContain(NAME_C.toLowerCase());

    const linked = await editSignature(signatureId, { mapConnectionId: connectionAB });
    expect(linked.audit).toEqual({ prev: { leads_to: null } });
  });

  it('leaves out a previous type that has no wormhole code', async () => {
    const signatureId = await newSignature({ typeId: UNCODED_TYPE });
    const row = await editSignature(signatureId, { typeId: HOLE_TYPE });
    expect(row.audit).toBeNull();
    expect(rendered(row)).toEqual([{ key: 'type', from: null, to: HOLE_CODE }]);
  });

  it('records note fields, and a title only when it was edited', async () => {
    const noteId = idOf(
      committed(
        await createNote({
          mapId,
          characterId: null,
          title: 'Staging',
          content: 'Dock up',
          severity: 'neutral',
          positionX: 0,
          positionY: 0,
        }),
      ),
    );
    const edit = async (patch: UpdateNotePatch) =>
      stored(committed(await updateNote({ mapId, noteId, characterId: null, patch })));

    const body = await edit({ content: 'Undock' });
    expect(body.audit).toEqual({ prev: { body: 'Dock up' } });
    expect(rendered(body)).toEqual([{ key: 'body', from: 'Dock up', to: 'Undock' }]);

    const resubmitted = await edit({ title: 'Staging', severity: 'red', locked: true });
    expect(resubmitted.audit).toEqual({ prev: { severity: 'neutral', locked: false } });
    expect(resubmitted.changed).not.toContain('title');

    const renamed = await edit({ title: 'Rally' });
    expect(renamed.audit).toEqual({ prev: { title: 'Staging' } });
    expect(rendered(renamed)).toEqual([{ key: 'title', from: 'Staging', to: 'Rally' }]);

    expect((await edit({ positionX: 5, positionY: 5 })).audit).toBeNull();
  });

  it('records nothing for a system drag', async () => {
    expect((await editSystem({ positionX: 5, positionY: 5 })).audit).toBeNull();
  });

  it('reads the previous value inside the committing transaction', async () => {
    const signatureId = await newSignature();
    const second = await db.transaction(async (tx) => {
      const edit = async (name: string) =>
        committed(
          await updateSignature({ mapId, signatureId, characterId: null, patch: { name }, tx }),
        );
      await edit('first');
      return edit('second');
    });
    expect((await stored(second)).audit).toEqual({ prev: { name: 'first' } });
  });

  it('chains concurrent edits, so each records the value it replaced', async () => {
    await editSystem({ tag: 'T0' });
    const tags = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
    const rows = await Promise.all(tags.map((tag) => editSystem({ tag })));
    const [final] = await db
      .select({ tag: apMapSystem.tag })
      .from(apMapSystem)
      .where(eq(apMapSystem.id, systemA));
    const replaced = rows.map((row) => row.audit?.prev?.tag);
    expect(replaced.sort()).toEqual(['T0', ...tags].filter((tag) => tag !== final!.tag));
  });

  it('broadcasts no previous value', async () => {
    await editSystem({ alias: 'Before' });
    const listener = new Client({ connectionString: env.DATABASE_URL });
    await listener.connect();
    try {
      const received = new Promise<string>((resolve) => {
        listener.on('notification', (msg) => resolve(msg.payload ?? ''));
      });
      await listener.query(`LISTEN "map:${mapId}"`);
      const row = await editSystem({ alias: 'After' });
      const message: unknown = JSON.parse(await received);
      expect(message).toEqual({
        kind: 'system.updated',
        eventId: expect.any(Number),
        id: systemA.toString(),
        alias: 'After',
      });
      expect(row.payload).toEqual(message);
      expect(row.audit).toMatchObject({ prev: { alias: 'Before' } });
    } finally {
      await listener.end();
    }
  });
});

async function cleanup() {
  const maps = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, MAP_NAME));
  const mapIds = maps.map((m) => m.id);
  if (mapIds.length > 0) {
    await db.delete(apMapEvent).where(inArray(apMapEvent.mapId, mapIds));
    // Cascades to connections and signatures.
    await db.delete(apMapSystem).where(inArray(apMapSystem.mapId, mapIds));
    await db.delete(apMap).where(inArray(apMap.id, mapIds));
  }
  await db.delete(universeWormhole).where(eq(universeWormhole.typeId, HOLE_TYPE));
  await db.delete(universeType).where(inArray(universeType.id, [HOLE_TYPE, UNCODED_TYPE]));
  await db.delete(universeGroup).where(eq(universeGroup.id, GROUP));
  await db.delete(universeCategory).where(eq(universeCategory.id, CATEGORY));
  await db
    .delete(universeSystem)
    .where(inArray(universeSystem.id, [SYSTEM_A, SYSTEM_B, SYSTEM_C]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
