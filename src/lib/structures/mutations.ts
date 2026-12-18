import 'server-only';
import { eq, type InferInsertModel } from 'drizzle-orm';
import { db } from '@/db/client';
import { apStructure, apStructureEvent } from '@/db/schema';
import { upsertCorporations } from './corporations';
import { notifyStructureIntelChange } from './structureIntelNotify';
import type { IntelScopeOwner } from './guard';
import type { ApStructure } from '@/types';

/**
 * Structure-intel mutations. Rows are not tied to a map in the schema; commits do
 * not use `commitMapEvent`, but each write fans out `structureIntel` on the map
 * WebSocket via `notifyStructureIntelChange`.
 *
 * Every mutation writes the `ap_structure` row AND one `ap_structure_event`
 * audit row in the same transaction, stamped with the acting character, so that
 * — since a structure is editable by people other than its creator — griefers
 * remain identifiable. The audit row also carries the row's tenancy denormalized, since
 * a `delete` event outlives the row it describes. Deletes are hard deletes; the
 * audit row carries the full pre-delete snapshot so the intel stays recoverable.
 */

export type CreateStructureInput = {
  systemId: number;
  name: string;
  structureTypeId: number;
  ownerCorporationId?: number | null;
  ownerName?: string | null;
  notes?: string | null;
  characterId: bigint | null;
  /** Who may see the row, derived by the caller from the map it was written on. */
  scope: IntelScopeOwner;
  viaClient?: string | null;
};

export type UpdateStructurePatch = {
  name?: string;
  structureTypeId?: number;
  ownerCorporationId?: number | null;
  ownerName?: string | null;
  notes?: string | null;
};

export type UpdateStructureInput = {
  structureId: bigint;
  patch: UpdateStructurePatch;
  characterId: bigint | null;
  viaClient?: string | null;
};

export type DeleteStructureInput = {
  structureId: bigint;
  characterId: bigint | null;
  viaClient?: string | null;
};

/**
 * Resolve the owner corp picked in the dialog into the stored FK. The corp name
 * is seeded into `universe_corporation` (so the FK target exists and the name is
 * cached) and only the id is stored on the structure. Returns null when no corp
 * is set. Run before the structure transaction — a stray cache row is harmless
 * if it aborts.
 */
async function resolveOwnerCorporationId(
  corpId: number | null | undefined,
  name: string | null | undefined,
): Promise<bigint | null> {
  const trimmedName = name?.trim() || null;
  if (corpId != null && trimmedName) {
    await upsertCorporations([{ id: corpId, name: trimmedName }]);
    return BigInt(corpId);
  }
  return null;
}

/**
 * The row's tenancy, for denormalizing onto its `ap_structure_event` row. The
 * event table holds the full pre-delete snapshot, so it has to carry the scope
 * itself — on a delete the parent row it would otherwise be read from is gone.
 */
function scopeOf(row: ApStructure): IntelScopeOwner {
  return {
    scope: row.scope,
    scopeCharacterId: row.scopeCharacterId,
    scopeCorporationId: row.scopeCorporationId,
    scopeAllianceId: row.scopeAllianceId,
  };
}

/** Plain JSON snapshot of a structure row for the audit `payload` (no bigints/Dates). */
function snapshot(row: ApStructure, viaClient?: string | null) {
  return {
    id: row.id.toString(),
    systemId: row.systemId,
    name: row.name,
    structureTypeId: row.structureTypeId,
    ownerCorporationId: row.ownerCorporationId?.toString() ?? null,
    notes: row.notes,
    createdByCharacterId: row.createdByCharacterId?.toString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(viaClient ? { viaClient } : {}),
  };
}

function auditPayload(
  body: Record<string, unknown>,
  viaClient?: string | null,
): Record<string, unknown> {
  return viaClient ? { ...body, viaClient } : body;
}

/** Insert a structure + a `create` audit event. Returns the new row. */
export async function createStructure(input: CreateStructureInput): Promise<ApStructure> {
  const ownerCorporationId = await resolveOwnerCorporationId(
    input.ownerCorporationId,
    input.ownerName,
  );
  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(apStructure)
      .values({
        systemId: input.systemId,
        name: input.name,
        structureTypeId: input.structureTypeId,
        ownerCorporationId,
        notes: input.notes ?? null,
        createdByCharacterId: input.characterId,
        ...input.scope,
      })
      .returning();
    await tx.insert(apStructureEvent).values({
      structureId: inserted!.id,
      systemId: inserted!.systemId,
      characterId: input.characterId,
      kind: 'create',
      payload: snapshot(inserted!, input.viaClient),
      ...scopeOf(inserted!),
    });
    return inserted!;
  });
  await notifyStructureIntelChange({
    kind: 'create',
    structure: row,
    structureId: row.id,
    systemId: row.systemId,
    scope: input.scope,
  });
  return row;
}

/**
 * Patch a structure (only present keys change; `updated_at` always bumps) + an
 * `update` audit event carrying the patch. Returns the updated row, or null if
 * the id does not exist (no event written).
 */
export async function updateStructure(input: UpdateStructureInput): Promise<ApStructure | null> {
  const { patch } = input;
  // The dialog sends both owner fields together; either key present means the
  // owner is being set. The corp name only seeds the cache — the structure
  // stores just the FK.
  const ownerKeyPresent = 'ownerCorporationId' in patch || 'ownerName' in patch;
  const ownerCorporationId = ownerKeyPresent
    ? await resolveOwnerCorporationId(patch.ownerCorporationId, patch.ownerName)
    : null;
  const row = await db.transaction(async (tx) => {
    const set: Partial<InferInsertModel<typeof apStructure>> = { updatedAt: new Date() };
    if ('name' in patch) set.name = patch.name;
    if ('structureTypeId' in patch) set.structureTypeId = patch.structureTypeId;
    if (ownerKeyPresent) set.ownerCorporationId = ownerCorporationId;
    if ('notes' in patch) set.notes = patch.notes;

    const [updated] = await tx
      .update(apStructure)
      .set(set)
      .where(eq(apStructure.id, input.structureId))
      .returning();
    if (!updated) return null;

    await tx.insert(apStructureEvent).values({
      structureId: updated.id,
      systemId: updated.systemId,
      characterId: input.characterId,
      kind: 'update',
      payload: auditPayload(patch, input.viaClient),
      ...scopeOf(updated),
    });
    return updated;
  });
  if (!row) return null;
  await notifyStructureIntelChange({
    kind: 'update',
    structure: row,
    structureId: row.id,
    systemId: row.systemId,
    scope: scopeOf(row),
  });
  return row;
}

/**
 * Hard-delete a structure + a `delete` audit event holding the full pre-delete
 * snapshot. Returns the deleted row, or null if the id did not exist.
 */
export async function deleteStructure(input: DeleteStructureInput): Promise<ApStructure | null> {
  const row = await db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(apStructure)
      .where(eq(apStructure.id, input.structureId))
      .returning();
    if (!deleted) return null;

    await tx.insert(apStructureEvent).values({
      structureId: deleted.id,
      systemId: deleted.systemId,
      characterId: input.characterId,
      kind: 'delete',
      payload: snapshot(deleted, input.viaClient),
      ...scopeOf(deleted),
    });
    return deleted;
  });
  if (!row) return null;
  const scope = scopeOf(row);
  await notifyStructureIntelChange({
    kind: 'delete',
    structure: null,
    structureId: row.id,
    systemId: row.systemId,
    scope,
  });
  return row;
}
