import 'server-only';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { db } from '@/db/client';
import { apMapSystem, apStructure } from '@/db/schema';
import {
  createStructure,
  deleteStructure,
  updateStructure,
} from '@/lib/structures/mutations';
import {
  requireIntelTenant,
  resolveIntelViewer,
  scopeAdmits,
  type IntelScopeOwner,
} from '@/lib/structures/guard';
import { structuresForSystems, withTypeName } from '@/lib/structures/read';
import {
  userApiMainCharacter,
  userApiNotFound,
  userApiPathId,
} from './mutationHelpers';
import type {
  UserApiMutationContext,
  UserApiMutationOutcome,
  UserApiServe,
  UserApiTokenRecord,
} from '@/types';

const createBodySchema = z.object({
  systemId: z.number().int().positive(),
  name: z.string().min(1).max(100),
  structureTypeId: z.number().int().positive(),
  ownerCorporationId: z.number().int().positive().nullable().optional(),
  ownerName: z.string().max(100).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const updateBodySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  structureTypeId: z.number().int().positive().optional(),
  ownerCorporationId: z.number().int().positive().nullable().optional(),
  ownerName: z.string().max(100).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

function errorBody(code: string, error: string): string {
  return JSON.stringify({ ok: false, error, code });
}

function weakEtag(value: unknown): string {
  const digest = createHash('sha256').update(JSON.stringify(value)).digest('base64url');
  return `W/"${digest.slice(0, 27)}"`;
}

async function systemOnMap(mapId: bigint, systemId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: apMapSystem.id })
    .from(apMapSystem)
    .where(
      and(
        eq(apMapSystem.mapId, mapId),
        eq(apMapSystem.systemId, systemId),
        eq(apMapSystem.visible, true),
      ),
    )
    .limit(1);
  return row !== undefined;
}

async function mapTenancyForMain(
  record: UserApiTokenRecord,
): Promise<
  | { tenant: { characterId: bigint; scope: IntelScopeOwner } }
  | UserApiMutationOutcome
> {
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;
  const tenant = await requireIntelTenant(record.map.id, characterId);
  if (!tenant.ok || !tenant.scope) return userApiNotFound();
  return { tenant: { characterId, scope: tenant.scope } };
}

async function structureVisibleToMain(
  structureId: bigint,
  record: UserApiTokenRecord,
): Promise<bigint | UserApiMutationOutcome> {
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;
  const viewer = await resolveIntelViewer(characterId);
  if (!viewer) return userApiNotFound();
  if (viewer.isAdmin) return characterId;

  const [row] = await db
    .select({
      scope: apStructure.scope,
      scopeCharacterId: apStructure.scopeCharacterId,
      scopeCorporationId: apStructure.scopeCorporationId,
      scopeAllianceId: apStructure.scopeAllianceId,
    })
    .from(apStructure)
    .where(eq(apStructure.id, structureId));
  if (!row || !scopeAdmits(row, viewer)) return userApiNotFound();
  return characterId;
}

/** `GET /api/v1/structures?systemId=` — structure intel the main may see on this map. */
export const serveUserApiStructures: UserApiServe = async (request, record) => {
  const mainId = userApiMainCharacter(record);
  if (typeof mainId !== 'bigint') {
    return {
      status: mainId.status,
      body: errorBody(mainId.code, mainId.error),
      etag: null,
    };
  }
  const raw = request.nextUrl.searchParams.get('systemId');
  const systemId = raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(systemId) || systemId <= 0) {
    return {
      status: 400,
      body: errorBody('invalid_request', 'systemId is required.'),
      etag: null,
    };
  }
  if (!(await systemOnMap(record.map.id, systemId))) {
    return { status: 404, body: errorBody('not_found', 'Not found.'), etag: null };
  }
  const tenant = await requireIntelTenant(record.map.id, mainId);
  if (!tenant.ok) {
    return { status: 404, body: errorBody('not_found', 'Not found.'), etag: null };
  }
  const rows = await structuresForSystems(record.map.id, [systemId], mainId);
  const data = rows[systemId] ?? [];
  const payload = { data };
  const generatedAt = new Date().toISOString();
  const body = JSON.stringify({ ok: true, ...payload, generatedAt });
  return {
    body,
    etag: weakEtag({ data }),
  };
};

export async function serveUserApiStructureCreate(
  request: NextRequest,
  record: UserApiTokenRecord,
): Promise<UserApiMutationOutcome> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, status: 400, code: 'invalid_request', error: 'Invalid JSON.' };
  }
  const parsed = createBodySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: parsed.error.issues[0]?.message ?? 'Invalid input.',
    };
  }
  const tenancy = await mapTenancyForMain(record);
  if (!('tenant' in tenancy)) return tenancy;
  if (!(await systemOnMap(record.map.id, parsed.data.systemId))) {
    return userApiNotFound();
  }

  try {
    const row = await createStructure({
      ...parsed.data,
      characterId: tenancy.tenant.characterId,
      scope: tenancy.tenant.scope,
      viaClient: record.token.client,
    });
    const data = await withTypeName(row);
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Could not save structure.',
    };
  }
}

export async function serveUserApiStructureUpdate(
  request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const structureId = await userApiPathId(ctx, 'structureId');
  if (structureId === null) return userApiNotFound();
  const tenancy = await mapTenancyForMain(record);
  if (!('tenant' in tenancy)) return tenancy;
  const [existing] = await db
    .select({ systemId: apStructure.systemId })
    .from(apStructure)
    .where(eq(apStructure.id, structureId))
    .limit(1);
  if (!existing || !(await systemOnMap(record.map.id, existing.systemId))) return userApiNotFound();
  const allowed = await structureVisibleToMain(structureId, record);
  if (typeof allowed !== 'bigint') return allowed;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, status: 400, code: 'invalid_request', error: 'Invalid JSON.' };
  }
  const parsed = updateBodySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: parsed.error.issues[0]?.message ?? 'Invalid input.',
    };
  }

  const row = await updateStructure({
    structureId,
    patch: parsed.data,
    characterId: allowed,
    viaClient: record.token.client,
  });
  if (!row) return userApiNotFound();
  const data = await withTypeName(row);
  return { ok: true, data };
}

export async function serveUserApiStructureDelete(
  _request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const structureId = await userApiPathId(ctx, 'structureId');
  if (structureId === null) return userApiNotFound();
  const tenancy = await mapTenancyForMain(record);
  if (!('tenant' in tenancy)) return tenancy;
  const [existing] = await db
    .select({ systemId: apStructure.systemId })
    .from(apStructure)
    .where(eq(apStructure.id, structureId))
    .limit(1);
  if (!existing || !(await systemOnMap(record.map.id, existing.systemId))) return userApiNotFound();
  const allowed = await structureVisibleToMain(structureId, record);
  if (typeof allowed !== 'bigint') return allowed;

  const row = await deleteStructure({
    structureId,
    characterId: allowed,
    viaClient: record.token.client,
  });
  if (!row) return userApiNotFound();
  return { ok: true, data: { id: row.id.toString() } };
}