// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apCorporation,
  apInstance,
  apInstanceOwner,
  apMap,
  apMapApiToken,
  apMapEvent,
  apMapNote,
  apUser,
} from '@/db/schema';
import { POST as createPOST } from '@/app/api/v1/notes/route';
import { DELETE as deletePOST, PATCH as patchPOST } from '@/app/api/v1/notes/[noteId]/route';
import {
  clearUserApiAuthCache,
  invalidateUserApiMap,
} from '@/lib/userApi/authorize';
import { __resetUserApiRateLimit } from '@/lib/userApi/rateLimit';
import { generateUserApiToken } from '@/lib/userApi/token';
import { __resetUserApiUsage } from '@/lib/userApi/usage';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97349601n;
const MAIN = 97349611n;
const MAP_NAME = 'Notes Write API Map';
const emptyCtx = { params: Promise.resolve({}) };

describe.skipIf(!run)('user API note writes', () => {
  let mapId = 0n;
  let foreignNoteId = 0n;
  let token = '';
  let userId = 0;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapEvent);
    await db.delete(apMapNote);
    await db.delete(apMapApiToken);
    await db.delete(apMap).where(eq(apMap.name, MAP_NAME));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));

    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoUpdate({ target: apInstance.id, set: { userApiEnabled: true } });
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Notes Write Corp' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    userId = u!.id;
    await db.insert(apCharacter).values({
      id: MAIN,
      userId,
      name: 'Notes Write Main',
      ownerHash: 'notes-write-hash',
      authzLevel: 'member',
      corporationId: CORP,
      status: 'active',
    });
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, userId));

    const [map] = await db
      .insert(apMap)
      .values({
        name: MAP_NAME,
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['notes_write'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;

    const [otherMap] = await db
      .insert(apMap)
      .values({
        name: 'Notes Foreign Map',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['notes_write'],
      })
      .returning({ id: apMap.id });
    const [note] = await db
      .insert(apMapNote)
      .values({
        mapId: otherMap!.id,
        title: 'Foreign',
        content: null,
        severity: 'neutral',
        positionX: 0,
        positionY: 0,
        createdByCharacterId: MAIN,
        lastEditedByCharacterId: MAIN,
      })
      .returning({ id: apMapNote.id });
    foreignNoteId = note!.id;

    const minted = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: minted.hash,
      tokenPrefix: minted.prefix,
      label: 'notes write',
      scopes: ['notes_write'],
      client: 'eves-little-copilot',
    });
    token = minted.token;
  });

  beforeEach(() => {
    __resetUserApiRateLimit();
    __resetUserApiUsage();
    clearUserApiAuthCache();
    invalidateUserApiMap(mapId);
  });

  afterAll(async () => {
    await pool.end();
  });

  function auth() {
    return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  }

  it('refuses without notes_write', async () => {
    const ro = generateUserApiToken();
    await db.insert(apMapApiToken).values({
      mapId,
      userId,
      tokenHash: ro.hash,
      tokenPrefix: ro.prefix,
      label: 'ro',
      scopes: ['notes'],
    });
    const res = await createPOST!(
      new NextRequest('http://localhost/api/v1/notes', {
        method: 'POST',
        headers: { authorization: `Bearer ${ro.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Nope', positionX: 0, positionY: 0 }),
      }),
      emptyCtx,
    );
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('insufficient_scope');
  });

  it('creates, edits, deletes, and records via.client', async () => {
    const createRes = await createPOST!(
      new NextRequest('http://localhost/api/v1/notes', {
        method: 'POST',
        headers: auth(),
        body: JSON.stringify({ title: 'Watch', content: 'intel', positionX: 1, positionY: 2 }),
      }),
      emptyCtx,
    );
    expect(createRes.status).toBe(200);
    const noteId = (await createRes.json()).data.id as string;

    const [ev] = await db
      .select({ payload: apMapEvent.payload })
      .from(apMapEvent)
      .where(and(eq(apMapEvent.mapId, mapId), eq(apMapEvent.kind, 'note.created')))
      .orderBy(apMapEvent.id)
      .limit(1);
    expect((ev?.payload as { via?: { client: string } }).via?.client).toBe('eves-little-copilot');

    const patchRes = await patchPOST!(
      new NextRequest(`http://localhost/api/v1/notes/${noteId}`, {
        method: 'PATCH',
        headers: auth(),
        body: JSON.stringify({ title: 'Updated', severity: 'red' }),
      }),
      { params: Promise.resolve({ noteId }) },
    );
    expect(patchRes.status).toBe(200);

    const delRes = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/notes/${noteId}`, {
        method: 'DELETE',
        headers: auth(),
      }),
      { params: Promise.resolve({ noteId }) },
    );
    expect(delRes.status).toBe(200);
  });

  it('returns not_found for a note on another map', async () => {
    const res = await deletePOST!(
      new NextRequest(`http://localhost/api/v1/notes/${foreignNoteId}`, {
        method: 'DELETE',
        headers: auth(),
      }),
      { params: Promise.resolve({ noteId: foreignNoteId.toString() }) },
    );
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('not_found');
  });
});