// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apMap,
  apMapEvent,
  apMapSystem,
  universeConstellation,
  universeRegion,
  universeSystem,
} from '@/db/schema';
import { env } from '@/lib/env';
import { queryAuditLog } from '@/lib/map/auditFeed';
import { parseAuditQuery } from '@/lib/map/auditQuery';
import { pasteSignatures } from '@/lib/map/mutations/bulkSignatures';
import { createConnection, updateConnection } from '@/lib/map/mutations/connections';
import { commitMapEvent, type ActionResult } from '@/lib/map/mutations/core';
import { createNote, updateNote } from '@/lib/map/mutations/notes';
import { createSignature } from '@/lib/map/mutations/signatures';
import { addSystem, removeSystem, updateSystem } from '@/lib/map/mutations/systems';
import type { MapEventPayload } from '@/lib/realtime/protocol';

/**
 * The audit columns `commitMapEvent` writes beside each event, and the proof that
 * none of them reaches the `pg_notify` payload.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-columns
 */
const run = process.env.RUN_DB_TESTS === '1';

const REGION = 98079001;
const CONSTELLATION = 98079001;
const SYSTEM_A = 98079002;
const SYSTEM_B = 98079003;
const NAME_A = 'J179002';
const NAME_B = 'J179003';
const MAP_NAME = 'Audit Columns Test Map';

const expiresAt = () => new Date(Date.now() + 86_400_000);

let mapId = 0n;
let systemA = 0n;
let systemB = 0n;

function committed(result: ActionResult<MapEventPayload>): MapEventPayload {
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

function idOf(payload: MapEventPayload): bigint {
  if (!('id' in payload)) throw new Error(`${payload.kind} carries no id`);
  return BigInt(payload.id);
}

async function columnsOf(payload: MapEventPayload) {
  const [row] = await db
    .select({
      subjectId: apMapEvent.subjectId,
      systemIds: apMapEvent.systemIds,
      changed: apMapEvent.changed,
      searchText: apMapEvent.searchText,
      audit: apMapEvent.audit,
    })
    .from(apMapEvent)
    .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.id, BigInt(payload.eventId))));
  return row!;
}

describe.skipIf(!run)('audit columns on ap_map_event (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();

    await db.insert(universeRegion).values({ id: REGION, name: 'Audit Columns Region' });
    await db
      .insert(universeConstellation)
      .values({ id: CONSTELLATION, regionId: REGION, name: 'Audit Columns Const' });
    await db.insert(universeSystem).values([
      { id: SYSTEM_A, constellationId: CONSTELLATION, name: NAME_A, security: 'C4' },
      { id: SYSTEM_B, constellationId: CONSTELLATION, name: NAME_B, security: 'C5' },
    ]);
    const [m] = await db
      .insert(apMap)
      .values({ name: MAP_NAME, scope: 'all', type: 'private' })
      .returning({ id: apMap.id });
    mapId = m!.id;
    systemA = idOf(committed(await addSystem({ mapId, systemId: SYSTEM_A, characterId: null })));
    systemB = idOf(committed(await addSystem({ mapId, systemId: SYSTEM_B, characterId: null })));
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('fills them for a system event, naming the system', async () => {
    const payload = committed(
      await updateSystem({
        mapId,
        mapSystemId: systemA,
        characterId: null,
        patch: { status: 'hostile', tag: 'Q7' },
      }),
    );
    const row = await columnsOf(payload);
    expect(row.subjectId).toBe(systemA);
    expect(row.systemIds).toEqual([systemA]);
    expect([...row.changed].sort()).toEqual(['status', 'tag']);
    expect(row.searchText).toContain(NAME_A.toLowerCase());
    expect(row.searchText).toContain('hostile');
    expect(row.searchText).toContain('q7');
  });

  it('records the tags of the time, which later changes and the removal leave alone', async () => {
    const edit = async (mapSystemId: bigint, patch: { tag?: string | null; status?: 'hostile' | 'empty' }) =>
      committed(await updateSystem({ mapId, mapSystemId, characterId: null, patch }));
    await edit(systemA, { tag: 'A' });
    const whileA = await edit(systemA, { status: 'empty' });
    const retagged = await edit(systemA, { tag: 'Static' });
    const gone = committed(await removeSystem({ mapId, mapSystemId: systemA, characterId: null }));
    const back = committed(await addSystem({ mapId, systemId: SYSTEM_A, characterId: null }));
    const untagged = await edit(systemA, { tag: null });

    const id = systemA.toString();
    const request = async (scheme: 'none' | 'abc' | '0121') => {
      await db.update(apMap).set({ tagScheme: scheme }).where(eq(apMap.id, mapId));
      const { rows } = await queryAuditLog({
        mapId,
        query: parseAuditQuery(`system:${NAME_A} "c4a"`).query,
        from: null,
        to: null,
        sort: 'asc',
        limit: 50,
        hideActors: false,
      });
      return rows;
    };
    expect((await columnsOf(whileA)).audit).toEqual({ prev: { status: 'hostile' }, tags: { [id]: 'A' } });
    expect((await columnsOf(retagged)).audit).toEqual({ prev: { tag: 'A' }, tags: { [id]: 'Static' } });
    expect((await columnsOf(gone)).audit).toEqual({ tags: { [id]: 'Static' } });
    expect((await columnsOf(back)).audit).toEqual({ tags: { [id]: 'Static' } });
    expect((await columnsOf(untagged)).audit).toEqual({ prev: { tag: 'Static' } });
    for (const payload of [whileA, retagged, gone]) expect(payload).not.toHaveProperty('tags');

    // Found by its code under any scheme, shown with its class on an ABC map only.
    const codes = async (scheme: 'none' | 'abc' | '0121') =>
      (await request(scheme)).map(({ targets }) => targets[0]!.code);
    try {
      expect(await codes('abc')).toEqual(['C4A', 'C4A', 'C4 Static']);
      expect(await codes('0121')).toEqual(['A', 'A', 'Static']);
      expect(await codes('none')).toEqual(['A', 'A', 'Static']);
    } finally {
      await db.update(apMap).set({ tagScheme: 'none' }).where(eq(apMap.id, mapId));
    }
  });

  it('fills them for connection events, naming both ends', async () => {
    const created = committed(
      await createConnection({
        mapId,
        characterId: null,
        sourceMapSystemId: systemA,
        targetMapSystemId: systemB,
        scope: 'wh',
      }),
    );
    const connectionId = idOf(created);
    expect(await columnsOf(created)).toMatchObject({
      subjectId: connectionId,
      systemIds: [systemA, systemB],
      changed: [],
    });

    const updated = committed(
      await updateConnection({
        mapId,
        connectionId,
        characterId: null,
        patch: { massStatus: 'critical', sourceBubbled: true, targetBubbled: true },
      }),
    );
    const row = await columnsOf(updated);
    expect(row.subjectId).toBe(connectionId);
    expect(row.systemIds).toEqual([systemA, systemB]);
    // Two bubble changes, one per end, give one key.
    expect([...row.changed].sort()).toEqual(['bubble', 'mass']);
    expect(row.searchText).toContain(NAME_A.toLowerCase());
    expect(row.searchText).toContain(NAME_B.toLowerCase());
    expect(row.searchText).toContain('critical');
  });

  it('fills them for a signature event, naming its system', async () => {
    const payload = committed(
      await createSignature({
        mapId,
        mapSystemId: systemA,
        characterId: null,
        sigId: 'AUD-001',
        groupKey: 'gas',
        name: 'Barren Perimeter Reservoir',
        expiresAt: expiresAt(),
      }),
    );
    const row = await columnsOf(payload);
    expect(row.subjectId).toBe(idOf(payload));
    expect(row.systemIds).toEqual([systemA]);
    expect(row.changed).toEqual([]);
    expect(row.searchText).toContain('aud-001');
    expect(row.searchText).toContain(NAME_A.toLowerCase());
    expect(row.searchText).toContain('barren perimeter reservoir');
  });

  it('fills them for a note event and leaves the defaults on a drag', async () => {
    const created = committed(
      await createNote({
        mapId,
        characterId: null,
        title: 'Staging Rules',
        content: null,
        severity: 'neutral',
        positionX: 0,
        positionY: 0,
      }),
    );
    const noteId = idOf(created);
    const edited = committed(
      await updateNote({
        mapId,
        noteId,
        characterId: null,
        patch: { content: 'Keep the **static** clear' },
      }),
    );
    const row = await columnsOf(edited);
    expect(row).toMatchObject({ subjectId: noteId, systemIds: [], changed: ['body'] });
    expect(row.searchText).toContain('staging rules');
    expect(row.searchText).toContain('keep the static clear');

    const empty = { subjectId: null, systemIds: [], changed: [], searchText: null, audit: null };
    const noteDrag = committed(
      await updateNote({ mapId, noteId, characterId: null, patch: { positionX: 9, positionY: 9 } }),
    );
    expect(await columnsOf(noteDrag)).toEqual(empty);
    const systemDrag = committed(
      await updateSystem({
        mapId,
        mapSystemId: systemA,
        characterId: null,
        patch: { positionX: 9, positionY: 9 },
      }),
    );
    expect(await columnsOf(systemDrag)).toEqual(empty);
  });

  it('gives an event with no subject its search text and a null subject', async () => {
    const payload = committed(
      await commitMapEvent({
        mapId,
        characterId: null,
        kind: 'map.update',
        mutate: async () => ({ id: mapId.toString(), name: MAP_NAME, deleteEolConnections: true }),
      }),
    );
    const row = await columnsOf(payload);
    expect(row).toMatchObject({ subjectId: null, systemIds: [] });
    expect([...row.changed].sort()).toEqual(['name', 'settings']);
    expect(row.searchText).toContain('delete eol connections');
  });

  it('resolves a system placed earlier in the same transaction', async () => {
    const [placed] = await db
      .insert(apMap)
      .values({ name: MAP_NAME, scope: 'all', type: 'private' })
      .returning({ id: apMap.id });
    const texts = await db.transaction(async (tx) => {
      const added = committed(
        await addSystem({ mapId: placed!.id, systemId: SYSTEM_B, characterId: null, tx }),
      );
      await commitMapEvent({
        mapId: placed!.id,
        characterId: null,
        kind: 'system.removed',
        tx,
        mutate: async () => ({ id: idOf(added).toString() }),
      });
      return tx
        .select({ searchText: apMapEvent.searchText })
        .from(apMapEvent)
        .where(and(eq(apMapEvent.mapId, placed!.id), eq(apMapEvent.kind, 'system.removed')));
    });
    expect(texts).toHaveLength(1);
    expect(texts[0]!.searchText).toContain(NAME_B.toLowerCase());
  });

  it('broadcasts the event payload and nothing else', async () => {
    const listener = new Client({ connectionString: env.DATABASE_URL });
    await listener.connect();
    try {
      const received = new Promise<string>((resolve) => {
        listener.on('notification', (msg) => resolve(msg.payload ?? ''));
      });
      await listener.query(`LISTEN "map:${mapId}"`);
      const payload = committed(
        await updateSystem({
          mapId,
          mapSystemId: systemB,
          characterId: null,
          patch: { alias: 'Back door' },
        }),
      );
      expect(JSON.parse(await received)).toEqual({
        kind: 'system.updated',
        eventId: payload.eventId,
        id: systemB.toString(),
        alias: 'Back door',
      });
      expect((await columnsOf(payload)).searchText).toContain('back door');
    } finally {
      await listener.end();
    }
  });

  it('fills them for every event of a bulk paste, in one transaction', async () => {
    const row = (sigId: string) => ({
      sigId,
      name: null,
      groupName: null,
      signal: '4.2%',
      classKind: 'signature' as const,
      groupKey: null,
      typeId: null,
    });
    const result = await pasteSignatures({
      mapId,
      mapSystemId: systemB,
      characterId: null,
      rows: [row('PST-001'), row('PST-002'), row('PST-003')],
      options: {
        addMissing: true,
        updateExisting: true,
        removeMissing: true,
        removeOrphanedConnections: false,
      },
      defaultExpiresAt: expiresAt(),
    });
    if (!result.ok) throw new Error(result.error);
    const events = await db
      .select({
        xid: sql<string>`${apMapEvent}.xmin::text`,
        systemIds: apMapEvent.systemIds,
        searchText: apMapEvent.searchText,
      })
      .from(apMapEvent)
      .where(
        and(
          eq(apMapEvent.mapId, mapId),
          inArray(apMapEvent.id, result.data.payloads.map((p) => BigInt(p.eventId))),
        ),
      )
      .orderBy(apMapEvent.id);
    expect(events).toHaveLength(3);
    expect(new Set(events.map((e) => e.xid)).size).toBe(1);
    events.forEach((event, i) => {
      expect(event.systemIds).toEqual([systemB]);
      expect(event.searchText).toContain(`pst-00${i + 1}`);
      expect(event.searchText).toContain(NAME_B.toLowerCase());
    });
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
  await db.delete(universeSystem).where(inArray(universeSystem.id, [SYSTEM_A, SYSTEM_B]));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, CONSTELLATION));
  await db.delete(universeRegion).where(eq(universeRegion.id, REGION));
}
