import 'server-only';
import { z } from 'zod';
import type { NextRequest } from 'next/server';
import { mapNoteSeverity } from '@/db/schema';
import { createNote, deleteNote, updateNote } from '@/lib/map/mutations/notes';
import { apertureConfig } from '../../../aperture.config';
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
  title: z.string().min(1).max(apertureConfig.MAP_NOTE_TITLE_MAX_LENGTH),
  content: z.string().max(apertureConfig.MAP_NOTE_CONTENT_MAX_LENGTH).nullable().optional(),
  severity: z.enum(mapNoteSeverity.enumValues).optional(),
  positionX: z.number(),
  positionY: z.number(),
});

const updateBodySchema = z.object({
  title: z.string().min(1).max(apertureConfig.MAP_NOTE_TITLE_MAX_LENGTH).optional(),
  content: z.string().max(apertureConfig.MAP_NOTE_CONTENT_MAX_LENGTH).nullable().optional(),
  severity: z.enum(mapNoteSeverity.enumValues).optional(),
  locked: z.boolean().optional(),
  positionX: z.number().optional(),
  positionY: z.number().optional(),
});

function invalidateNotes(record: UserApiTokenRecord) {
  invalidateUserApiProjection(record.map.id, 'notes');
}

export async function serveUserApiNoteCreate(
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

  const result = await createNote({
    mapId: record.map.id,
    characterId,
    title: parsed.data.title,
    content: parsed.data.content ?? null,
    severity: parsed.data.severity ?? 'neutral',
    positionX: parsed.data.positionX,
    positionY: parsed.data.positionY,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateNotes(record);
  return outcome;
}

export async function serveUserApiNoteUpdate(
  request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const noteId = await userApiPathId(ctx, 'noteId');
  if (noteId === null) return userApiNotFound();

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

  const result = await updateNote({
    mapId: record.map.id,
    noteId,
    characterId,
    patch: parsed.data,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateNotes(record);
  return outcome;
}

export async function serveUserApiNoteDelete(
  _request: NextRequest,
  record: UserApiTokenRecord,
  ctx?: UserApiMutationContext,
): Promise<UserApiMutationOutcome> {
  const noteId = await userApiPathId(ctx, 'noteId');
  if (noteId === null) return userApiNotFound();
  const characterId = userApiMainCharacter(record);
  if (typeof characterId !== 'bigint') return characterId;

  const result = await deleteNote({
    mapId: record.map.id,
    noteId,
    characterId,
    via: userApiVia(record),
  });
  const outcome = userApiActionResult(result);
  if (outcome.ok) invalidateNotes(record);
  return outcome;
}