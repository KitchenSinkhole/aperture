import 'server-only';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { systemStatus } from '@/db/schema';
import { addSystem, removeSystem, updateSystem } from '@/lib/map/mutations/systems';
import { invalidateUserApiProjection } from './cache';
import {
  userApiActionResult,
  userApiMainCharacter,
  userApiNotFound,
  userApiPathId,
  userApiVia,
} from './mutationHelpers';
import type { UserApiMutationContext, UserApiMutationOutcome, UserApiTokenRecord } from '@/types';

const createBodySchema = z.object({
  systemId: z.number().int().positive(),
  positionX: z.number().optional(),
  positionY: z.number().optional(),
});

const updateBodySchema = z.object({
  alias: z.string().max(100).nullable().optional(),
  tag: z.string().max(50).nullable().optional(),
  status: z.enum(systemStatus.enumValues).optional(),
  intelNotes: z.string().nullable().optional(),
  locked: z.boolean().optional(),
  rallyAt: z.string().datetime().nullable().optional(),
  positionX: z.number().optional(),
  positionY: z.number().optional(),
});

function invalidateMap(record: UserApiTokenRecord) {
  invalidateUserApiProjection(record.map.id, 'map');
}

export async function serveUserApiSystemCreate(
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
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const result = await addSystem({
    mapId: record.map.id,
    systemId: parsed.data.systemId,
    characterId,
    positionX: parsed.data.positionX,
    positionY: parsed.data.positionY,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateMap(record);
  return outcome;
}

export async function serveUserApiSystemUpdate(
  request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const mapSystemId = await userApiPathId(ctx, 'systemId');
  if (mapSystemId === null) return userApiNotFound();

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
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const { rallyAt, ...rest } = parsed.data;
  const patch: Parameters<typeof updateSystem>[0]['patch'] = { ...rest };
  if (rallyAt !== undefined) patch.rallyAt = rallyAt ? new Date(rallyAt) : null;

  const result = await updateSystem({
    mapId: record.map.id,
    mapSystemId,
    characterId,
    patch,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateMap(record);
  return outcome;
}

export async function serveUserApiSystemDelete(
  _request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const mapSystemId = await userApiPathId(ctx, 'systemId');
  if (mapSystemId === null) return userApiNotFound();
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const result = await removeSystem({
    mapId: record.map.id,
    mapSystemId,
    characterId,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateMap(record);
  return outcome;
}