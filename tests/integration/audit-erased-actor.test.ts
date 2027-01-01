// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { runAuditBackfill } from '@/lib/map/auditBackfill';
import { queryAuditLog } from '@/lib/map/auditFeed';
import { AUDIT_DEFAULT_QUERY, parseAuditQuery } from '@/lib/map/auditQuery';
import { summarizeAudit } from '@/lib/map/auditSummary';
import { traceAuditSubject } from '@/lib/map/auditTrace';
import { commitMapEvent } from '@/lib/map/mutations/core';
import { deleteConnection } from '@/lib/map/mutations/connections';

/**
 * Events of a pilot whose account was deleted stay a pilot's events, and a failed
 * mutation tells the client nothing of its query.
 *
 *   docker compose up -d && pnpm db:migrate && RUN_DB_TESTS=1 pnpm test audit-erased-actor
 */
const run = process.env.RUN_DB_TESTS === '1';

const PLACE = 98109301;
const PILOT = 98109311n;
const MAP_NAME = 'Audit Erased Actor Test Map';
const NOW = new Date(Date.UTC(2026, 11, 5, 13));

let mapId = 0n;
let mapSystemId = '';
let erasedId = '';
let automatedId = '';

const selection = (q: string, hideActors = false) => {
  const { query, errors } = parseAuditQuery(q);
  expect(errors).toEqual([]);
  return { mapId, query, from: null, to: null, hideActors };
};
const rows = async (q: string, hideActors = false) =>
  (await queryAuditLog({ ...selection(q, hideActors), sort: 'asc', limit: 50 })).rows;
const ids = async (q: string) => (await rows(q)).map(({ id }) => id);

describe.skipIf(!run)('audit events of a deleted pilot (real Postgres)', () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await cleanup();
    await db.insert(universeRegion).values({ id: PLACE, name: 'Audit Erased Region' });
    await db
      .insert(universeConstellation)
      .values({ id: PLACE, regionId: PLACE, name: 'Audit Erased Const' });
    await db
      .insert(universeSystem)
      .values({ id: PLACE, constellationId: PLACE, name: 'J810930', security: 'C4' });
    const [user] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    await db.insert(apCharacter).values({
      id: PILOT,
      userId: user!.id,
      name: 'Gone Erasetest',
      ownerHash: 'audit-erased-hash',
      status: 'active',
    });
    const [map] = await db
      .insert(apMap)
      .values({ name: MAP_NAME, scope: 'all', type: 'corp', ownerCorporationId: 98109321n })
      .returning({ id: apMap.id });
    mapId = map!.id;
    const [system] = await db
      .insert(apMapSystem)
      .values({ mapId, systemId: PLACE, visible: true })
      .returning({ id: apMapSystem.id });
    mapSystemId = system!.id.toString();

    const inserted = await db
      .insert(apMapEvent)
      .values(
        [PILOT, null].map((characterId, index) => ({
          mapId,
          characterId,
          occurredAt: new Date(NOW.getTime() - 60_000 * (2 - index)),
          kind: 'system.updated',
          payload: {
            kind: 'system.updated',
            eventId: 1,
            id: mapSystemId,
            status: index === 0 ? 'hostile' : 'friendly',
          },
        })),
      )
      .returning({ id: apMapEvent.id });
    [erasedId, automatedId] = inserted.map(({ id }) => id.toString()) as [string, string];

    await db.delete(apUser).where(eq(apUser.id, user!.id));
    await runAuditBackfill({ mapIds: [mapId] });
  });

  afterAll(async () => {
    await cleanup();
    await pool.end();
  });

  it('marks the events that the deletion cleared, and only those', async () => {
    const stored = await db
      .select({ id: apMapEvent.id, isErased: apMapEvent.actorErased })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, mapId), isNull(apMapEvent.characterId)))
      .orderBy(apMapEvent.occurredAt);
    expect(stored).toEqual([
      { id: BigInt(erasedId), isErased: true },
      { id: BigInt(automatedId), isErased: false },
    ]);
  });

  it('lists them by default, as a pilot with no name', async () => {
    expect(await rows(AUDIT_DEFAULT_QUERY)).toMatchObject([
      { id: erasedId, source: 'pilot', actor: null },
    ]);
    expect(await ids('source:pilot')).toEqual([erasedId]);
    expect(await ids('source:automation')).toEqual([automatedId]);
    expect(await ids('-source:pilot')).toEqual([automatedId]);
    expect(await ids('')).toEqual([erasedId, automatedId]);
  });

  it('does not say during Blackout that the pilot was deleted', async () => {
    const [row] = await rows(AUDIT_DEFAULT_QUERY, true);
    expect(row).toMatchObject({ id: erasedId, source: 'pilot' });
    expect(row).not.toHaveProperty('actor');
  });

  it('counts only the other event as automation', async () => {
    const all = await summarizeAudit(selection(''), NOW);
    expect(all).toMatchObject({ total: 2, facets: { automation: 1, pilots: 0 } });
    expect((await summarizeAudit(selection(AUDIT_DEFAULT_QUERY), NOW)).total).toBe(1);
  });

  it('keeps the two apart among the people of a trace', async () => {
    const trace = await traceAuditSubject(
      {
        mapId,
        type: 'system',
        id: BigInt(mapSystemId),
        includeSignatures: true,
        includeNearby: false,
        hideActors: false,
      },
      NOW,
    );
    expect(trace!.people).toEqual([
      { who: 'deleted', mainId: null, mainName: null, changes: 1, jumps: 0 },
      { who: 'automation', mainId: null, mainName: null, changes: 1, jumps: 0 },
    ]);
  });

  it('tells the client nothing of a query that failed', async () => {
    const result = await commitMapEvent({
      // No such map, so the insert of the event fails.
      mapId: 9_000_000_000_000_000n,
      characterId: null,
      kind: 'connection.delete',
      mutate: async (_tx, _eventId, audit) => {
        audit.jumps = [{ t: NOW.toISOString(), m: 1, c: PILOT.toString(), s: null }];
        return { id: '1', source: mapSystemId, target: mapSystemId };
      },
    });
    expect(result).toEqual({
      ok: false,
      error: 'The change could not be saved. Please try again.',
    });
  });

  it('still says why a change was refused', async () => {
    expect(
      await deleteConnection({
        mapId,
        characterId: null,
        connectionId: 9_000_000_000_000_000n,
        cause: 'manual_removed',
      }),
    ).toEqual({ ok: false, error: 'Connection not found on map.' });
  });
});

async function cleanup() {
  await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
  const [pilot] = await db
    .select({ userId: apCharacter.userId })
    .from(apCharacter)
    .where(eq(apCharacter.id, PILOT));
  if (pilot) await db.delete(apUser).where(eq(apUser.id, pilot.userId));
  await db.delete(universeSystem).where(eq(universeSystem.id, PLACE));
  await db.delete(universeConstellation).where(eq(universeConstellation.id, PLACE));
  await db.delete(universeRegion).where(eq(universeRegion.id, PLACE));
}
