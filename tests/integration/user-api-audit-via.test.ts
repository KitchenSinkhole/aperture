// @vitest-environment node
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '@/db/client';
import {
  apCharacter,
  apCorporation,
  apInstance,
  apInstanceOwner,
  apMap,
  apMapApiToken,
  apMapEvent,
  apUser,
} from '@/db/schema';
import { queryAuditEvents } from '@/lib/map/audit';
import { commitMapEvent } from '@/lib/map/mutations/core';
import type { ApiScope } from '@/types';

const run = process.env.RUN_DB_TESTS === '1';
const CORP = 97349501n;
const MAIN = 97349511n;

describe.skipIf(!run)('audit via.client attribution', () => {
  let mapId = 0n;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: 'src/db/migrations' });
    await db.delete(apMapEvent);
    await db.delete(apMapApiToken);
    const maps = await db.select({ id: apMap.id }).from(apMap).where(eq(apMap.name, 'Audit Via Map'));
    for (const m of maps) await db.delete(apMap).where(eq(apMap.id, m.id));
    await db.delete(apCharacter).where(eq(apCharacter.id, MAIN));
    await db
      .delete(apInstanceOwner)
      .where(and(eq(apInstanceOwner.principalKind, 'corporation'), eq(apInstanceOwner.principalId, CORP)));
    await db.delete(apCorporation).where(eq(apCorporation.id, CORP));
    await db
      .insert(apInstance)
      .values({ id: 1, accessMode: 'restricted', userApiEnabled: true })
      .onConflictDoNothing();
    await db.insert(apInstanceOwner).values({ principalKind: 'corporation', principalId: CORP }).onConflictDoNothing();
    await db.insert(apCorporation).values({ id: CORP, name: 'Audit Corp' }).onConflictDoNothing();
    const [u] = await db.insert(apUser).values({}).returning({ id: apUser.id });
    await db.insert(apCharacter).values({
      id: MAIN,
      userId: u!.id,
      name: 'Audit Main',
      ownerHash: 'audit-hash',
      authzLevel: 'member',
      corporationId: CORP,
      status: 'active',
    }).onConflictDoNothing();
    await db.update(apUser).set({ mainCharacterId: MAIN }).where(eq(apUser.id, u!.id));
    const [map] = await db
      .insert(apMap)
      .values({
        name: 'Audit Via Map',
        scope: 'wh',
        type: 'corp',
        ownerCorporationId: CORP,
        apiEnabled: true,
        apiScopes: ['map'],
      })
      .returning({ id: apMap.id });
    mapId = map!.id;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('surfaces viaClientName on API writes and omits it under hideActors', async () => {
    await commitMapEvent({
      mapId,
      characterId: MAIN,
      kind: 'api.enabled',
      via: { client: 'eves-little-copilot' },
      mutate: async (tx) => {
        await tx.update(apMap).set({ apiEnabled: true, apiScopes: ['map'] }).where(eq(apMap.id, mapId));
        return { scopes: ['map'] as ApiScope[] };
      },
    });

    const visible = await queryAuditEvents({ mapId, limit: 5 });
    expect(visible.rows[0]?.viaClientName).toBe("Eve's Little CoPilot");

    const hidden = await queryAuditEvents({ mapId, limit: 5, hideActors: true });
    expect(hidden.rows[0]?.viaClientName).toBeUndefined();
    expect(hidden.rows[0]?.characterName).toBeUndefined();
  });
});