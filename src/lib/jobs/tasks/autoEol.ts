import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { apertureConfig } from '../../../../aperture.config';
import { db } from '@/db/client';
import { apMapConnection } from '@/db/schema';
import { autoEolDueSql, LIFETIME_ATTRIBUTE, readLifetimeAttributeId } from '@/lib/map/autoEolDue';
import { commitMapEvent } from '@/lib/map/mutations/core';
import type { MapEventPatch } from '@/lib/realtime/protocol';
import { withInstrumentation } from '../withInstrumentation';
import type { JobModule } from '../registry';

/**
 * Auto-EOL cron: on maps that opt in via `ap_map.auto_eol_connections`, mark a
 * never-EOL'd wormhole `('eol', 'auto')` once it is within
 * `WORMHOLE_EOL_NOMINAL_MS` of its type's catalogued lifetime (dogma
 * `wormholeMaxStableTime`, minutes). The mark is an estimate, not a sighting:
 * the row's `eol_source` says so, and `eol_at` is stamped to the mark time so
 * its countdown runs the full `eol` stage from when it appears. `eolExpiry`
 * never reaps an estimate; a pilot's confirm restamps it `observed` and starts
 * the reap clock.
 *
 * When a hole is due is `autoEolDueSql`, shared with the clear path in
 * `updateConnection`. Disagreeing bound codes (only a mistyped sig, since one
 * end of a hole is always K162) resolve no type and are treated as untyped.
 *
 * Runs under the bare-tsx worker: nothing reachable from here may import
 * `server-only`, so the attribute lookup and the static join live in SQL
 * rather than in the `server-only` wormhole catalog readers.
 */

const NAME = 'auto-eol';

type AutoEolNotes = {
  scanned: number;
  marked: number;
  failed: number;
  unresolvedAttribute?: string;
};

async function markAutoEol(): Promise<AutoEolNotes> {
  const attrId = await readLifetimeAttributeId(db);
  if (attrId === null) {
    return { scanned: 0, marked: 0, failed: 0, unresolvedAttribute: LIFETIME_ATTRIBUTE };
  }

  const candidates = await db.execute<{ connection_id: string; map_id: string }>(sql`
    select c.id as connection_id, c.map_id
    from ap_map_connection c
    join ap_map m on m.id = c.map_id
    where m.auto_eol_connections
      and m.deleted_at is null
      and c.scope = 'wh'
      and c.eol_stage = 'none'
      and c.eol_source is null
      and c.confirmed_at is not null
      and ${autoEolDueSql(attrId)}
    order by c.created_at
    limit ${apertureConfig.JOB_DELETE_BATCH_SIZE}
  `);

  let marked = 0;
  let failed = 0;
  for (const row of candidates.rows) {
    const connectionId = BigInt(row.connection_id);
    const mapId = BigInt(row.map_id);
    const result = await commitMapEvent({
      mapId,
      characterId: null,
      kind: 'connection.update',
      mutate: async (tx, _eventId, audit) => {
        // Conditional so a scout's write since the candidate select wins.
        // `updated_at` is left alone: it feeds the death snapshot's
        // `lastAliveAt`, and an estimate is not a sighting.
        const [hit] = await tx
          .update(apMapConnection)
          .set({ eolStage: 'eol', eolSource: 'auto', eolAt: sql`now()` })
          .where(
            and(
              eq(apMapConnection.id, connectionId),
              eq(apMapConnection.mapId, mapId),
              eq(apMapConnection.eolStage, 'none'),
              isNull(apMapConnection.eolSource),
              isNotNull(apMapConnection.confirmedAt),
            ),
          )
          .returning({
            id: apMapConnection.id,
            source: apMapConnection.sourceMapSystemId,
            target: apMapConnection.targetMapSystemId,
            eolAt: apMapConnection.eolAt,
          });
        if (!hit) throw new Error('Connection no longer eligible.');
        // The update's own condition, so it is the value it replaced.
        audit.prev = { eol: 'none' };
        const patch: MapEventPatch<'connection.update'> = {
          id: hit.id.toString(),
          source: hit.source.toString(),
          target: hit.target.toString(),
          eolStage: 'eol',
          eolAt: hit.eolAt ? hit.eolAt.toISOString() : null,
          eolSource: 'auto',
        };
        return patch;
      },
    });
    if (result.ok) marked += 1;
    else failed += 1;
  }

  return { scanned: candidates.rows.length, marked, failed };
}

export const autoEol: JobModule = {
  name: NAME,
  cron: '*/5 * * * *',
  run: withInstrumentation(NAME, markAutoEol),
};
