import 'server-only';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { connectionScope, eolStage, whJumpMass, whMass } from '@/db/schema';
import {
  createConnection,
  deleteConnection,
  updateConnection,
} from '@/lib/map/mutations/connections';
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
  source: z.string().regex(/^\d+$/),
  target: z.string().regex(/^\d+$/),
  scope: z.enum(connectionScope.enumValues),
  massStatus: z.enum(whMass.enumValues).optional(),
  jumpMassClass: z.enum(whJumpMass.enumValues).nullable().optional(),
  eolStage: z.enum(eolStage.enumValues).optional(),
  preserveMass: z.boolean().optional(),
  isRolling: z.boolean().optional(),
  isStatic: z.boolean().optional(),
  sourceBubbled: z.boolean().optional(),
  targetBubbled: z.boolean().optional(),
});

const updateBodySchema = z.object({
  scope: z.enum(connectionScope.enumValues).optional(),
  massStatus: z.enum(whMass.enumValues).optional(),
  jumpMassClass: z.enum(whJumpMass.enumValues).nullable().optional(),
  eolStage: z.enum(eolStage.enumValues).optional(),
  preserveMass: z.boolean().optional(),
  isRolling: z.boolean().optional(),
  isStatic: z.boolean().optional(),
  sourceBubbled: z.boolean().optional(),
  targetBubbled: z.boolean().optional(),
});

function invalidateMap(record: UserApiTokenRecord) {
  invalidateUserApiProjection(record.map.id, 'map');
}

export async function serveUserApiConnectionCreate(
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

  const result = await createConnection({
    mapId: record.map.id,
    characterId,
    sourceMapSystemId: BigInt(parsed.data.source),
    targetMapSystemId: BigInt(parsed.data.target),
    scope: parsed.data.scope,
    massStatus: parsed.data.massStatus,
    jumpMassClass: parsed.data.jumpMassClass,
    eolStage: parsed.data.eolStage,
    preserveMass: parsed.data.preserveMass,
    isRolling: parsed.data.isRolling,
    isStatic: parsed.data.isStatic,
    sourceBubbled: parsed.data.sourceBubbled,
    targetBubbled: parsed.data.targetBubbled,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateMap(record);
  return outcome;
}

export async function serveUserApiConnectionUpdate(
  request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const connectionId = await userApiPathId(ctx, 'connectionId');
  if (connectionId === null) return userApiNotFound();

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

  const result = await updateConnection({
    mapId: record.map.id,
    connectionId,
    characterId,
    patch: parsed.data,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateMap(record);
  return outcome;
}

export async function serveUserApiConnectionDelete(
  _request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const connectionId = await userApiPathId(ctx, 'connectionId');
  if (connectionId === null) return userApiNotFound();
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const result = await deleteConnection({
    mapId: record.map.id,
    connectionId,
    characterId,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateMap(record);
  return outcome;
}