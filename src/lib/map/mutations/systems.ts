import 'server-only';
import { and, eq, inArray, ne, or, type InferInsertModel } from 'drizzle-orm';
import { db } from '@/db/client';
import {
  apCharacter,
  apMap,
  apMapConnection,
  apMapSystem,
  systemStatus,
  universeStargateEdge,
} from '@/db/schema';
import { buildSystemNode } from '../systemNode';
import { assignTagOnAdd } from '@/lib/tagging/service';
import { commitMapEvent, enqueueWebhookDispatch, type ActionResult, type Tx } from './core';
import { createConnection, deleteConnection } from './connections';
import type { MapEventPatch, MapEventPayload } from '@/lib/realtime/protocol';
import type { AuditPrev } from '@/types';

/**
 * System-level map mutations. Each commits one system event (one `ap_map_event`
 * row → one realtime broadcast); `removeSystem` also commits a `connection.delete`
 * for every connection it deletes. Per the CLAUDE.md lifecycle
 * rule, systems are never hard-deleted: removal flips `visible = false` so prior
 * intel/tags/status survive a re-add.
 */

type SystemStatus = (typeof systemStatus.enumValues)[number];

/** Resolve an acting character's name for the lock-attribution payload. */
async function resolveCharacterName(tx: Tx, characterId: bigint | null): Promise<string | null> {
  if (characterId === null) return null;
  const [row] = await tx
    .select({ name: apCharacter.name })
    .from(apCharacter)
    .where(eq(apCharacter.id, characterId));
  return row?.name ?? null;
}

/**
 * Current values of the audited fields `patch` is about to replace. Takes the row
 * lock the update takes anyway, so no concurrent edit can land in between. A drag
 * replaces none of them and reads nothing.
 */
async function readPreviousValues(tx: Tx, input: UpdateSystemInput): Promise<AuditPrev> {
  const { patch } = input;
  const prev: AuditPrev = {};
  if (Object.keys(patch).every((key) => key === 'positionX' || key === 'positionY')) return prev;

  const [cur] = await tx
    .select({
      alias: apMapSystem.alias,
      tag: apMapSystem.tag,
      status: apMapSystem.status,
      intelNotes: apMapSystem.intelNotes,
      locked: apMapSystem.locked,
      rallyAt: apMapSystem.rallyAt,
    })
    .from(apMapSystem)
    .where(and(eq(apMapSystem.id, input.mapSystemId), eq(apMapSystem.mapId, input.mapId)))
    .for('no key update');
  if (!cur) throw new Error('System not found on map.');

  if ('alias' in patch) prev.alias = cur.alias;
  if ('tag' in patch) prev.tag = cur.tag;
  if ('status' in patch) prev.status = cur.status;
  if ('intelNotes' in patch) prev.intel = cur.intelNotes;
  if ('locked' in patch) prev.locked = cur.locked;
  if ('rallyAt' in patch) prev.rally = cur.rallyAt?.toISOString() ?? null;
  return prev;
}

export type AddSystemInput = {
  mapId: bigint;
  /** EVE solar-system id (`universe_system.id`). */
  systemId: number;
  characterId: bigint | null;
  positionX?: number;
  positionY?: number;
  /** Optional outer transaction (joined by `addSystemWithStargateLinks` so the add + its gate links commit atomically). */
  tx?: Tx;
};

/** The system.added event plus any auto-created `stargate` connection events, in commit order. */
export type AddSystemResult = {
  payloads: MapEventPayload[];
};

export type RemoveSystemInput = {
  mapId: bigint;
  /** `ap_map_system.id` (the xyflow node id). */
  mapSystemId: bigint;
  characterId: bigint | null;
  /** Optional outer transaction (joined by `subchain.ts` to drop a whole branch atomically). */
  tx?: Tx;
};

/** Fields a client may change on a placed system. Omitted keys are left untouched. */
export type UpdateSystemPatch = {
  alias?: string | null;
  tag?: string | null;
  status?: SystemStatus;
  intelNotes?: string | null;
  locked?: boolean;
  /** Non-null sets a rally point; null clears it. */
  rallyAt?: Date | null;
  positionX?: number;
  positionY?: number;
};

export type UpdateSystemInput = {
  mapId: bigint;
  mapSystemId: bigint;
  characterId: bigint | null;
  patch: UpdateSystemPatch;
};

/**
 * Add a solar system to a map. Inserts a new visible row, or — reusing the
 * `(map_id, system_id)` unique row — flips a previously-removed one back to
 * `visible = true` while leaving its alias/tag/status/intel intact. Emits
 * `system.added` carrying the full node body the canvas needs to render it.
 */
export function addSystem(input: AddSystemInput): Promise<ActionResult<MapEventPayload>> {
  return commitMapEvent({
    mapId: input.mapId,
    characterId: input.characterId,
    kind: 'system.added',
    tx: input.tx,
    mutate: async (tx) => {
      const now = new Date();
      const reactivate: Partial<InferInsertModel<typeof apMapSystem>> = {
        visible: true,
        lastVisibleAt: now,
        updatedAt: now,
      };
      if (input.positionX !== undefined) reactivate.positionX = input.positionX;
      if (input.positionY !== undefined) reactivate.positionY = input.positionY;

      const [row] = await tx
        .insert(apMapSystem)
        .values({
          mapId: input.mapId,
          systemId: input.systemId,
          visible: true,
          positionX: input.positionX,
          positionY: input.positionY,
        })
        .onConflictDoUpdate({
          target: [apMapSystem.mapId, apMapSystem.systemId],
          set: reactivate,
        })
        .returning({ id: apMapSystem.id });

      // Auto-tagging. ABC assigns here so the tag rides in the
      // `system.added` payload; 0121 clears any tag preserved by the upsert and
      // re-tags later on reconnect. No-op when the map runs no scheme.
      await assignTagOnAdd(tx, input.mapId, row!.id);

      return buildSystemNode(tx, row!.id);
    },
  });
}

/**
 * Remove a system from a map: flip `visible = false` (the row persists). Emits
 * `system.removed`, preceded by a `connection.delete` for each abyssal link the
 * removal deletes, all in one transaction.
 */
export function removeSystem(input: RemoveSystemInput): Promise<ActionResult<MapEventPayload>> {
  return commitMapEvent({
    mapId: input.mapId,
    characterId: input.characterId,
    kind: 'system.removed',
    tx: input.tx,
    mutate: async (tx) => {
      // Locked-system delete guard: a locked system is a full block on removal —
      // it forces a mindful unlock before deletion (issue #157). Applies to every
      // delete path, since they all route through here (single, group, subchain,
      // disconnected); a locked system anywhere in a subchain rolls the whole
      // batch back.
      const [target] = await tx
        .select({ locked: apMapSystem.locked })
        .from(apMapSystem)
        .where(and(eq(apMapSystem.id, input.mapSystemId), eq(apMapSystem.mapId, input.mapId)));
      if (!target) throw new Error('System not found on map.');
      if (target.locked) {
        throw new Error('Cannot remove a locked system. Unlock it first.');
      }

      // Home-system delete guard: the auto-tagging Home is the
      // node both schemes calculate from and must not be removable while
      // designated. Clear it in map settings first.
      const [map] = await tx
        .select({ homeMapSystemId: apMap.homeMapSystemId })
        .from(apMap)
        .where(eq(apMap.id, input.mapId));
      if (map?.homeMapSystemId === input.mapSystemId) {
        throw new Error('Cannot remove the Home system while it is designated. Clear Home in map settings first.');
      }

      const now = new Date();
      const [row] = await tx
        .update(apMapSystem)
        .set({ visible: false, lastVisibleAt: now, updatedAt: now })
        .where(and(eq(apMapSystem.id, input.mapSystemId), eq(apMapSystem.mapId, input.mapId)))
        .returning({ id: apMapSystem.id });
      if (!row) throw new Error('System not found on map.');

      // Dormant the incident wormhole connections rather than deleting them: a
      // soft-removed system's wh links become memory (kept for an in-place
      // restore once the sig is re-pasted — Stage 4), hidden from the view via
      // `loadMapForView`'s `confirmed_at IS NOT NULL` filter. The single
      // `system.removed` broadcast already prunes every incident connection on
      // each client regardless of scope, so live + reload now agree. `stargate`
      // and `jumpbridge` links stay confirmed and re-link structurally via
      // `addSystemWithStargateLinks` on re-add.
      await tx
        .update(apMapConnection)
        .set({ confirmedAt: null })
        .where(
          and(
            eq(apMapConnection.mapId, input.mapId),
            eq(apMapConnection.scope, 'wh'),
            or(
              eq(apMapConnection.sourceMapSystemId, input.mapSystemId),
              eq(apMapConnection.targetMapSystemId, input.mapSystemId),
            ),
          ),
        );

      // Abyssal traces are hard-deleted instead. A filament is single-use, so
      // the link can never be re-traversed and nothing will ever re-confirm it;
      // left dormant it would resurface the moment that system id is re-added,
      // and left confirmed it would resurface immediately. Deleting the node is
      // the only cleanup lever an operator has over a folded filament trace, so
      // it has to actually remove the edge. Each goes through `deleteConnection`,
      // because an abyssal link can carry logged jumps and the log cascades with
      // the row. Locking the links here makes a concurrent removal of the other
      // end's system wait and then skip them, rather than fail on a missing row.
      const abyssalLinks = await tx
        .select({ id: apMapConnection.id })
        .from(apMapConnection)
        .where(
          and(
            eq(apMapConnection.mapId, input.mapId),
            eq(apMapConnection.scope, 'abyssal'),
            or(
              eq(apMapConnection.sourceMapSystemId, input.mapSystemId),
              eq(apMapConnection.targetMapSystemId, input.mapSystemId),
            ),
          ),
        )
        .orderBy(apMapConnection.id)
        .for('update');
      for (const link of abyssalLinks) {
        const deleted = await deleteConnection({
          mapId: input.mapId,
          connectionId: link.id,
          characterId: input.characterId,
          cause: 'manual_removed',
          tx,
        });
        if (!deleted.ok) throw new Error(deleted.error);
      }

      return { id: row.id.toString() };
    },
  });
}

/** Update a system's intel/position fields. Only the keys present in `patch` change. Emits `system.updated`. */
export function updateSystem(input: UpdateSystemInput): Promise<ActionResult<MapEventPayload>> {
  return commitMapEvent({
    mapId: input.mapId,
    characterId: input.characterId,
    kind: 'system.updated',
    mutate: async (tx, _eventId, audit) => {
      const { patch } = input;
      audit.prev = await readPreviousValues(tx, input);

      const set: Partial<InferInsertModel<typeof apMapSystem>> = { updatedAt: new Date() };
      if ('alias' in patch) set.alias = patch.alias;
      if ('tag' in patch) set.tag = patch.tag;
      if ('status' in patch) set.status = patch.status;
      if ('intelNotes' in patch) set.intelNotes = patch.intelNotes;
      // Locking stamps the actor; unlocking clears the attribution.
      if ('locked' in patch) {
        set.locked = patch.locked;
        set.lockedByCharacterId = patch.locked ? input.characterId : null;
      }
      if ('rallyAt' in patch) set.rallyAt = patch.rallyAt;
      if ('positionX' in patch) set.positionX = patch.positionX;
      if ('positionY' in patch) set.positionY = patch.positionY;

      const [row] = await tx
        .update(apMapSystem)
        .set(set)
        .where(and(eq(apMapSystem.id, input.mapSystemId), eq(apMapSystem.mapId, input.mapId)))
        .returning({ id: apMapSystem.id });
      if (!row) throw new Error('System not found on map.');

      const out: MapEventPatch<'system.updated'> = { id: row.id.toString() };
      if ('alias' in patch) out.alias = patch.alias;
      if ('tag' in patch) out.tag = patch.tag;
      if ('status' in patch) out.status = patch.status;
      if ('intelNotes' in patch) out.intelNotes = patch.intelNotes;
      if ('locked' in patch) {
        out.locked = patch.locked;
        const lockedById = patch.locked ? input.characterId : null;
        out.lockedByCharacterId = lockedById === null ? null : Number(lockedById);
        out.lockedByName = patch.locked ? await resolveCharacterName(tx, input.characterId) : null;
      }
      if ('rallyAt' in patch) out.rallyAt = patch.rallyAt ? patch.rallyAt.toISOString() : null;
      if ('positionX' in patch) out.positionX = patch.positionX;
      if ('positionY' in patch) out.positionY = patch.positionY;
      return out;
    },
  });
}

/**
 * Add a solar system and auto-link it to every system already on the map that
 * shares an in-game stargate with it (`universe_stargate_edge`). The system add
 * plus each `stargate` connection commit atomically under one transaction and
 * return as an ordered `MapEventPayload[]` (the `system.added` event first), so
 * the client folds them like a bulk paste.
 *
 * K-space / Pochven systems pick up gate links; wormhole systems have no
 * stargate edges and so add with zero extra events. A re-added system that
 * already carries `stargate` links to a neighbour is not duplicated.
 */
export async function addSystemWithStargateLinks(
  input: AddSystemInput,
): Promise<ActionResult<AddSystemResult>> {
  try {
    const payloads = await db.transaction(async (tx) => {
      const out: MapEventPayload[] = [];

      const added = await addSystem({ ...input, tx });
      if (!added.ok) throw new Error(added.error);
      out.push(added.data);
      if (added.data.kind !== 'system.added') throw new Error('Unexpected add payload.');
      const newMapSystemId = BigInt(added.data.id);

      // Visible systems on this map that share a stargate with the new one. The
      // edge table is bidirectional (one row per direction); matching neighbour→new
      // is enough to catch every gate-adjacent system exactly once.
      const neighbors = await tx
        .select({ mapSystemId: apMapSystem.id })
        .from(apMapSystem)
        .innerJoin(
          universeStargateEdge,
          and(
            eq(universeStargateEdge.fromSystemId, apMapSystem.systemId),
            eq(universeStargateEdge.toSystemId, input.systemId),
          ),
        )
        .where(
          and(
            eq(apMapSystem.mapId, input.mapId),
            eq(apMapSystem.visible, true),
            ne(apMapSystem.id, newMapSystemId),
          ),
        );

      if (neighbors.length > 0) {
        const neighborIds = neighbors.map((n) => n.mapSystemId);
        // A removed system keeps its connection rows (soft-delete), so a re-add
        // can find pre-existing gate links — skip those to avoid duplicates.
        const existing = await tx
          .select({
            source: apMapConnection.sourceMapSystemId,
            target: apMapConnection.targetMapSystemId,
          })
          .from(apMapConnection)
          .where(
            and(
              eq(apMapConnection.mapId, input.mapId),
              eq(apMapConnection.scope, 'stargate'),
              or(
                and(
                  eq(apMapConnection.sourceMapSystemId, newMapSystemId),
                  inArray(apMapConnection.targetMapSystemId, neighborIds),
                ),
                and(
                  eq(apMapConnection.targetMapSystemId, newMapSystemId),
                  inArray(apMapConnection.sourceMapSystemId, neighborIds),
                ),
              ),
            ),
          );
        const newKey = newMapSystemId.toString();
        const linked = new Set<string>();
        for (const e of existing) {
          linked.add(e.source.toString() === newKey ? e.target.toString() : e.source.toString());
        }

        for (const n of neighbors) {
          if (linked.has(n.mapSystemId.toString())) continue;
          const conn = await createConnection({
            mapId: input.mapId,
            characterId: input.characterId,
            sourceMapSystemId: newMapSystemId,
            targetMapSystemId: n.mapSystemId,
            scope: 'stargate',
            tx,
          });
          if (!conn.ok) throw new Error(conn.error);
          out.push(conn.data);
        }
      }

      return out;
    });

    // Webhook fanout for the system add (preserves the standalone-add behaviour
    // the joined transaction would otherwise skip). The auto gate links are
    // structural and deliberately do NOT notify — they'd only add noise.
    await enqueueWebhookDispatch(input.mapId, payloads[0]!.eventId);

    return { ok: true, data: { payloads }, eventId: 0 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Add system failed.' };
  }
}

// `buildSystemNode` moved to `../systemNode.ts` so the location-poll
// fold (`src/lib/jobs/locationCommit.ts`) can share the same payload builder
// without inheriting this file's `'server-only'` guard.
