import 'server-only';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { eolStage, signatureActivity, signatureClassKind, signatureGroupKey } from '@/db/schema';
import {
  createSignature,
  deleteSignature,
  updateSignature,
} from '@/lib/map/mutations/signatures';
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
  mapSystemId: z.string().regex(/^\d+$/),
  mapConnectionId: z.string().regex(/^\d+$/).nullable().optional(),
  sigId: z.string().min(1).max(7),
  groupKey: z.enum(signatureGroupKey.enumValues).nullable().optional(),
  classKind: z.enum(signatureClassKind.enumValues).nullable().optional(),
  activityOverride: z.enum(signatureActivity.enumValues).nullable().optional(),
  typeId: z.number().int().positive().nullable().optional(),
  eolStage: z.enum(eolStage.enumValues).optional(),
  name: z.string().max(100).nullable().optional(),
  description: z.string().nullable().optional(),
  expiresAt: z.string().datetime(),
});

const updateBodySchema = z.object({
  mapConnectionId: z.string().regex(/^\d+$/).nullable().optional(),
  sigId: z.string().min(1).max(7).optional(),
  groupKey: z.enum(signatureGroupKey.enumValues).nullable().optional(),
  classKind: z.enum(signatureClassKind.enumValues).nullable().optional(),
  activityOverride: z.enum(signatureActivity.enumValues).nullable().optional(),
  typeId: z.number().int().positive().nullable().optional(),
  eolStage: z.enum(eolStage.enumValues).optional(),
  name: z.string().max(100).nullable().optional(),
  description: z.string().nullable().optional(),
  expiresAt: z.string().datetime().optional(),
});

function invalidJson(): UserApiMutationOutcome {
  return { ok: false, status: 400, code: 'invalid_request', error: 'Invalid JSON.' };
}

export async function serveUserApiSignatureCreate(
  request: NextRequest,
  record: UserApiTokenRecord,
): Promise<UserApiMutationOutcome> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return invalidJson();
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

  const mapSystemId = BigInt(parsed.data.mapSystemId);
  let mapConnectionId: bigint | null | undefined;
  if ('mapConnectionId' in parsed.data) {
    mapConnectionId =
      parsed.data.mapConnectionId === null || parsed.data.mapConnectionId === undefined
        ? parsed.data.mapConnectionId
        : BigInt(parsed.data.mapConnectionId);
  }

  const result = await createSignature({
    mapId: record.map.id,
    mapSystemId,
    mapConnectionId: mapConnectionId ?? null,
    characterId,
    sigId: parsed.data.sigId,
    groupKey: parsed.data.groupKey,
    classKind: parsed.data.classKind,
    activityOverride: parsed.data.activityOverride,
    typeId: parsed.data.typeId,
    eolStage: parsed.data.eolStage,
    name: parsed.data.name,
    description: parsed.data.description,
    expiresAt: new Date(parsed.data.expiresAt),
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateUserApiProjection(record.map.id, 'signatures');
  return outcome;
}

export async function serveUserApiSignatureUpdate(
  request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const signatureId = await userApiPathId(ctx, 'signatureId');
  if (signatureId === null) return userApiNotFound();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return invalidJson();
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

  const patch: Parameters<typeof updateSignature>[0]['patch'] = {};
  if ('mapConnectionId' in parsed.data) {
    patch.mapConnectionId =
      parsed.data.mapConnectionId === null || parsed.data.mapConnectionId === undefined
        ? parsed.data.mapConnectionId
        : BigInt(parsed.data.mapConnectionId);
  }
  if ('sigId' in parsed.data) patch.sigId = parsed.data.sigId;
  if ('groupKey' in parsed.data) patch.groupKey = parsed.data.groupKey;
  if ('classKind' in parsed.data) patch.classKind = parsed.data.classKind;
  if ('activityOverride' in parsed.data) patch.activityOverride = parsed.data.activityOverride;
  if ('typeId' in parsed.data) patch.typeId = parsed.data.typeId;
  if ('eolStage' in parsed.data) patch.eolStage = parsed.data.eolStage;
  if ('name' in parsed.data) patch.name = parsed.data.name;
  if ('description' in parsed.data) patch.description = parsed.data.description;
  if ('expiresAt' in parsed.data && parsed.data.expiresAt !== undefined) {
    patch.expiresAt = new Date(parsed.data.expiresAt);
  }

  const result = await updateSignature({
    mapId: record.map.id,
    signatureId,
    characterId,
    patch,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateUserApiProjection(record.map.id, 'signatures');
  return outcome;
}

export async function serveUserApiSignatureDelete(
  _request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const signatureId = await userApiPathId(ctx, 'signatureId');
  if (signatureId === null) return userApiNotFound();
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const result = await deleteSignature({
    mapId: record.map.id,
    signatureId,
    characterId,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateUserApiProjection(record.map.id, 'signatures');
  return outcome;
}