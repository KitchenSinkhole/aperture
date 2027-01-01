import 'server-only';
import { and, eq, sql, type InferInsertModel } from 'drizzle-orm';
import { apMapConnection, connectionScope, eolStage, whJumpMass, whMass } from '@/db/schema';
import { commitMapEvent, type ActionResult, type Tx } from './core';
import { assertSystemOnMap } from './tenancy';
import {
  readConnectionDeathSnapshot,
  readConnectionJumps,
} from '@/lib/map/connectionDeathSnapshot';
import { autoEolDueSql, readLifetimeAttributeId } from '@/lib/map/autoEolDue';
import type { MapEventPatch, MapEventPayload } from '@/lib/realtime/protocol';
import type { AuditPrev, EolSource } from '@/types';

/**
 * Connection-level map mutations (create / delete / update), each a single
 * `commitMapEvent` call. Unlike systems, connections are HARD-deleted on
 * collapse (CLAUDE.md: wormholes don't come back; attached signatures cascade).
 */

type ConnectionScope = (typeof connectionScope.enumValues)[number];
type WhMass = (typeof whMass.enumValues)[number];
type WhJumpMass = (typeof whJumpMass.enumValues)[number];
type EolStage = (typeof eolStage.enumValues)[number];

async function isAutoEolDue(tx: Tx, connectionId: bigint): Promise<boolean> {
  const attrId = await readLifetimeAttributeId(tx);
  if (attrId === null) return false;
  const res = await tx.execute<{ due: boolean }>(sql`
    select ${autoEolDueSql(attrId)} as due
    from ap_map_connection c
    where c.id = ${connectionId}
  `);
  return res.rows[0]?.due === true;
}

export type CreateConnectionInput = {
  mapId: bigint;
  characterId: bigint | null;
  sourceMapSystemId: bigint;
  targetMapSystemId: bigint;
  scope: ConnectionScope;
  massStatus?: WhMass;
  jumpMassClass?: WhJumpMass | null;
  eolStage?: EolStage;
  preserveMass?: boolean;
  isRolling?: boolean;
  isStatic?: boolean;
  sourceBubbled?: boolean;
  targetBubbled?: boolean;
  /** Optional outer transaction (joined by `addSystemWithStargateLinks` to commit gate links atomically with the system add). */
  tx?: Tx;
};

export type DeleteConnectionInput = {
  mapId: bigint;
  connectionId: bigint;
  characterId: bigint | null;
  /** Why it is being deleted. A `manual_removed` hole that was rolling or mass-critical records `rolled`. */
  cause: 'manual_removed' | 'sig_orphaned';
  /** `type_id`s of signatures bound to this connection that the caller already deleted in `tx`. */
  removedBoundSigTypeIds?: number[];
  /** Optional outer transaction (joined by `bulkSignatures.ts` to tear down orphan WH connections atomically with sig deletes). */
  tx?: Tx;
};

/** Fields a client may change on a connection. Omitted keys are left untouched. */
export type UpdateConnectionPatch = {
  scope?: ConnectionScope;
  massStatus?: WhMass;
  jumpMassClass?: WhJumpMass | null;
  eolStage?: EolStage;
  preserveMass?: boolean;
  isRolling?: boolean;
  isStatic?: boolean;
  sourceBubbled?: boolean;
  targetBubbled?: boolean;
};

export type UpdateConnectionInput = {
  mapId: bigint;
  connectionId: bigint;
  characterId: bigint | null;
  patch: UpdateConnectionPatch;
};

/** Create a connection between two map systems. Emits `connection.create` with the full edge body. */
export function createConnection(
  input: CreateConnectionInput,
): Promise<ActionResult<MapEventPayload>> {
  return commitMapEvent({
    mapId: input.mapId,
    characterId: input.characterId,
    kind: 'connection.create',
    tx: input.tx,
    mutate: async (tx) => {
      // Asserting both endpoints against input.mapId also guarantees the edge
      // cannot span two maps — no separate equality check needed.
      await assertSystemOnMap(tx, input.sourceMapSystemId, input.mapId);
      await assertSystemOnMap(tx, input.targetMapSystemId, input.mapId);

      const stage = input.eolStage ?? 'none';
      const [row] = await tx
        .insert(apMapConnection)
        .values({
          mapId: input.mapId,
          sourceMapSystemId: input.sourceMapSystemId,
          targetMapSystemId: input.targetMapSystemId,
          scope: input.scope,
          massStatus: input.massStatus ?? 'fresh',
          jumpMassClass: input.jumpMassClass ?? null,
          eolStage: stage,
          preserveMass: input.preserveMass ?? false,
          isRolling: input.isRolling ?? false,
          isStatic: input.isStatic ?? false,
          sourceBubbled: input.sourceBubbled ?? false,
          targetBubbled: input.targetBubbled ?? false,
          eolAt: stage !== 'none' ? new Date() : null,
          // A decaying stage from a caller is a human sighting. Creating at `none`
          // records no observation, so the hole stays eligible for an age estimate.
          eolSource: stage !== 'none' ? 'observed' : null,
          // Every create is a fresh assertion (manual draw, sig link, stargate
          // auto-link) → confirmed now. removeSystem dormants wh rows by NULLing this.
          confirmedAt: new Date(),
        })
        .returning({
          id: apMapConnection.id,
          source: apMapConnection.sourceMapSystemId,
          target: apMapConnection.targetMapSystemId,
          scope: apMapConnection.scope,
          massStatus: apMapConnection.massStatus,
          jumpMassClass: apMapConnection.jumpMassClass,
          eolStage: apMapConnection.eolStage,
          preserveMass: apMapConnection.preserveMass,
          isRolling: apMapConnection.isRolling,
          isStatic: apMapConnection.isStatic,
          sourceBubbled: apMapConnection.sourceBubbled,
          targetBubbled: apMapConnection.targetBubbled,
          eolAt: apMapConnection.eolAt,
          eolSource: apMapConnection.eolSource,
          createdAt: apMapConnection.createdAt,
        });
      return {
        id: row!.id.toString(),
        source: row!.source.toString(),
        target: row!.target.toString(),
        scope: row!.scope,
        massStatus: row!.massStatus,
        jumpMassClass: row!.jumpMassClass,
        eolStage: row!.eolStage,
        preserveMass: row!.preserveMass,
        isRolling: row!.isRolling,
        isStatic: row!.isStatic,
        sourceBubbled: row!.sourceBubbled,
        targetBubbled: row!.targetBubbled,
        eolAt: row!.eolAt ? row!.eolAt.toISOString() : null,
        createdAt: row!.createdAt.toISOString(),
        eolSource: row!.eolSource,
      };
    },
  });
}

/**
 * Hard-delete a connection (wormholes don't come back). Attached signatures and
 * the mass log cascade, so the death snapshot and jumps are read first, on the same tx.
 * Emits `connection.delete` → `{ id, source, target, ...ConnectionDeathSnapshot }`.
 */
export function deleteConnection(
  input: DeleteConnectionInput,
): Promise<ActionResult<MapEventPayload>> {
  return commitMapEvent({
    mapId: input.mapId,
    characterId: input.characterId,
    kind: 'connection.delete',
    tx: input.tx,
    mutate: async (tx, _eventId, audit) => {
      const snapshot = await readConnectionDeathSnapshot(tx, {
        connectionId: input.connectionId,
        mapId: input.mapId,
        cause: input.cause,
        removedBoundSigTypeIds: input.removedBoundSigTypeIds,
      });
      if (!snapshot) throw new Error('Connection not found on map.');
      audit.jumps = await readConnectionJumps(tx, input.connectionId);
      const [row] = await tx
        .delete(apMapConnection)
        .where(
          and(eq(apMapConnection.id, input.connectionId), eq(apMapConnection.mapId, input.mapId)),
        )
        .returning({
          id: apMapConnection.id,
          source: apMapConnection.sourceMapSystemId,
          target: apMapConnection.targetMapSystemId,
        });
      if (!row) throw new Error('Connection not found on map.');
      // Endpoints ride the payload so the audit/Discord can name the collapsed
      // hole — the connection row is gone after this delete.
      return {
        id: row.id.toString(),
        source: row.source.toString(),
        target: row.target.toString(),
        ...snapshot,
      };
    },
  });
}

/**
 * Update a connection's flags. Only keys present in `patch` change. Changing
 * `eolStage` re-stamps `eol_at` to *now* whenever the stage actually changes to
 * a non-`none` value (so the 1h `critical` window starts at the critical
 * observation, not the original 4h flag), preserves the existing stamp on a
 * repeat of the same stage (unless that stage was an `auto` estimate), and
 * clears it to null when set back to `none` — this `eol_at` feeds the
 * EOL-expiry cron. A non-`none` `eolStage` is a human write, so it stamps
 * `eol_source = 'observed'`; `none` stamps `observed` only over an `auto`
 * estimate. Emits `connection.update`.
 */
export function updateConnection(
  input: UpdateConnectionInput,
): Promise<ActionResult<MapEventPayload>> {
  return commitMapEvent({
    mapId: input.mapId,
    characterId: input.characterId,
    kind: 'connection.update',
    mutate: async (tx, _eventId, audit) => {
      const { patch } = input;
      // Takes the row lock the update takes anyway, so the values read here are
      // the ones it replaces.
      const [cur] = await tx
        .select({
          scope: apMapConnection.scope,
          massStatus: apMapConnection.massStatus,
          jumpMassClass: apMapConnection.jumpMassClass,
          preserveMass: apMapConnection.preserveMass,
          isRolling: apMapConnection.isRolling,
          isStatic: apMapConnection.isStatic,
          sourceBubbled: apMapConnection.sourceBubbled,
          targetBubbled: apMapConnection.targetBubbled,
          eolStage: apMapConnection.eolStage,
          eolAt: apMapConnection.eolAt,
          eolSource: apMapConnection.eolSource,
        })
        .from(apMapConnection)
        .where(
          and(eq(apMapConnection.id, input.connectionId), eq(apMapConnection.mapId, input.mapId)),
        )
        .for('no key update');
      if (!cur) throw new Error('Connection not found on map.');

      const prev: AuditPrev = {};
      if ('scope' in patch) prev.scope = cur.scope;
      if ('massStatus' in patch) prev.mass = cur.massStatus;
      if ('jumpMassClass' in patch) prev.size = cur.jumpMassClass;
      if ('preserveMass' in patch) prev.preserve_mass = cur.preserveMass;
      if ('isRolling' in patch) prev.rolling = cur.isRolling;
      if ('isStatic' in patch) prev.static = cur.isStatic;
      if ('eolStage' in patch) prev.eol = cur.eolStage;
      if ('sourceBubbled' in patch || 'targetBubbled' in patch) {
        prev.bubble = {
          ...('sourceBubbled' in patch && { source: cur.sourceBubbled }),
          ...('targetBubbled' in patch && { target: cur.targetBubbled }),
        };
      }
      audit.prev = prev;

      const set: Partial<InferInsertModel<typeof apMapConnection>> = { updatedAt: new Date() };
      if ('scope' in patch) set.scope = patch.scope;
      if ('massStatus' in patch) set.massStatus = patch.massStatus;
      if ('jumpMassClass' in patch) set.jumpMassClass = patch.jumpMassClass;
      if ('preserveMass' in patch) set.preserveMass = patch.preserveMass;
      if ('isRolling' in patch) set.isRolling = patch.isRolling;
      if ('isStatic' in patch) set.isStatic = patch.isStatic;
      if ('sourceBubbled' in patch) set.sourceBubbled = patch.sourceBubbled;
      if ('targetBubbled' in patch) set.targetBubbled = patch.targetBubbled;

      let nextEolAt: Date | null | undefined;
      let nextEolSource: EolSource | null | undefined;
      if ('eolStage' in patch && patch.eolStage !== undefined) {
        const nextStage = patch.eolStage;
        set.eolStage = nextStage;
        if (nextStage === 'none') {
          nextEolAt = null;
          // Clearing keeps the cron off the hole when it is an estimate, or when
          // it is already due one: a confirmed estimate looks exactly like a
          // human EOL, and a cleared due hole would be re-marked on the next
          // tick. Undoing a human EOL on a younger hole returns it to
          // never-staged, so an age estimate can still land; a repeat `none`
          // keeps whatever the row already says.
          if (cur.eolSource === 'auto') nextEolSource = 'observed';
          else if (cur.eolStage === 'none') nextEolSource = cur.eolSource;
          else nextEolSource = (await isAutoEolDue(tx, input.connectionId)) ? 'observed' : null;
        } else {
          nextEolSource = 'observed';
          // Re-stamp when the stage changes (e.g. eol → critical restarts the 1h
          // clock); keep the existing stamp when the same stage is re-applied by
          // a human. Re-applying it over an `auto` estimate is the confirming
          // sighting, so the clock restarts from it: the auto stamp was a guess.
          const keep = cur.eolStage === nextStage && cur.eolSource !== 'auto';
          nextEolAt = keep ? (cur.eolAt ?? new Date()) : new Date();
        }
        set.eolAt = nextEolAt;
        set.eolSource = nextEolSource;
      }

      const [row] = await tx
        .update(apMapConnection)
        .set(set)
        .where(
          and(eq(apMapConnection.id, input.connectionId), eq(apMapConnection.mapId, input.mapId)),
        )
        .returning({
          id: apMapConnection.id,
          source: apMapConnection.sourceMapSystemId,
          target: apMapConnection.targetMapSystemId,
        });
      if (!row) throw new Error('Connection not found on map.');

      // Endpoints ride every update so its audit entry self-describes even after
      // the connection is later hard-deleted.
      const out: MapEventPatch<'connection.update'> = {
        id: row.id.toString(),
        source: row.source.toString(),
        target: row.target.toString(),
      };
      if ('scope' in patch) out.scope = patch.scope;
      if ('massStatus' in patch) out.massStatus = patch.massStatus;
      if ('jumpMassClass' in patch) out.jumpMassClass = patch.jumpMassClass;
      if ('preserveMass' in patch) out.preserveMass = patch.preserveMass;
      if ('isRolling' in patch) out.isRolling = patch.isRolling;
      if ('isStatic' in patch) out.isStatic = patch.isStatic;
      if ('sourceBubbled' in patch) out.sourceBubbled = patch.sourceBubbled;
      if ('targetBubbled' in patch) out.targetBubbled = patch.targetBubbled;
      if ('eolStage' in patch && patch.eolStage !== undefined) {
        out.eolStage = patch.eolStage;
        out.eolAt = nextEolAt ? nextEolAt.toISOString() : null;
        out.eolSource = nextEolSource ?? null;
      }
      return out;
    },
  });
}
