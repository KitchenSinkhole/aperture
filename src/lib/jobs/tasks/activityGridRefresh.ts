import { setTimeout as sleep } from 'node:timers/promises';
import { and, eq, isNotNull, isNull, like, lt, notExists, or, sql } from 'drizzle-orm';
import type { JobHelpers } from 'graphile-worker';
import { apertureConfig } from '../../../../aperture.config';
import { db } from '@/db/client';
import { apMap, apMapSystem, apStructure, universeActivityGrid, universeSystem } from '@/db/schema';
import { weeklyActivity, ZkbRateLimitError } from '@/lib/integrations/zkb';
import { getLogger } from '@/lib/log/logger';
import type { ActivityGrid, ActivityGridEntity } from '@/types';
import { ZKB_QUEUE } from '../queues';
import { withInstrumentation } from '../withInstrumentation';
import type { JobModule } from '../registry';

const NAME = 'activity-grid-refresh';

const jobLog = getLogger('job');

type Entity = { entityType: ActivityGridEntity; entityId: bigint };

const entityTypeOf = (type: ActivityGridEntity) =>
  sql<ActivityGridEntity>`${type}::activity_grid_entity`.as('entity_type');
const entityIdOf = (id: typeof apMapSystem.systemId | typeof apStructure.ownerCorporationId) =>
  sql<bigint>`${id}::bigint`.as('entity_id');

const onLiveMap = and(eq(apMapSystem.visible, true), isNull(apMap.deletedAt));

/**
 * The entities whose grids somebody could look at: systems shown on a live map,
 * and the corporations owning structures in the wormhole systems among them.
 * Structures count whatever their scope, since the job acts for no viewer.
 */
const inUse = db
  .select({ entityType: entityTypeOf('system'), entityId: entityIdOf(apMapSystem.systemId) })
  .from(apMapSystem)
  .innerJoin(apMap, eq(apMap.id, apMapSystem.mapId))
  .where(onLiveMap)
  .union(
    db
      .select({
        entityType: entityTypeOf('corporation'),
        entityId: entityIdOf(apStructure.ownerCorporationId),
      })
      .from(apStructure)
      .innerJoin(universeSystem, eq(universeSystem.id, apStructure.systemId))
      .innerJoin(apMapSystem, eq(apMapSystem.systemId, apStructure.systemId))
      .innerJoin(apMap, eq(apMap.id, apMapSystem.mapId))
      .where(
        and(
          onLiveMap,
          like(universeSystem.security, 'C%'),
          isNotNull(apStructure.ownerCorporationId),
        ),
      ),
  )
  .as('in_use');

// Drizzle leaves the table off computed columns of a subquery, which is ambiguous
// beside the grid table's columns of the same names.
const inUseEntity = {
  entityType: sql<ActivityGridEntity>`in_use.entity_type`,
  entityId: sql`in_use.entity_id`.mapWith(universeActivityGrid.entityId),
};

const sameEntity = and(
  eq(universeActivityGrid.entityType, inUseEntity.entityType),
  eq(universeActivityGrid.entityId, inUseEntity.entityId),
);

async function deleteUnused(): Promise<number> {
  const rows = await db
    .delete(universeActivityGrid)
    .where(
      and(
        lt(
          universeActivityGrid.fetchedAt,
          sql`now() - make_interval(days => ${apertureConfig.ACTIVITY_GRID_RETENTION_DAYS})`,
        ),
        notExists(db.select({ one: sql`1` }).from(inUse).where(sameEntity)),
      ),
    )
    .returning({ entityId: universeActivityGrid.entityId });
  return rows.length;
}

async function dueEntities(): Promise<Entity[]> {
  return db
    .select(inUseEntity)
    .from(inUse)
    .leftJoin(universeActivityGrid, sameEntity)
    .where(
      or(
        isNull(universeActivityGrid.fetchedAt),
        lt(
          universeActivityGrid.fetchedAt,
          sql`now() - make_interval(hours => ${apertureConfig.ACTIVITY_GRID_MAX_AGE_HOURS})`,
        ),
      ),
    )
    // Random among the never fetched, so entities that keep failing cannot hold
    // the front of the queue for good.
    .orderBy(sql`${universeActivityGrid.fetchedAt} asc nulls first`, sql`random()`)
    .limit(apertureConfig.ACTIVITY_GRID_REFRESH_BATCH);
}

async function store(entity: Entity, hours: ActivityGrid | null): Promise<void> {
  await db
    .insert(universeActivityGrid)
    .values({ ...entity, hours })
    .onConflictDoUpdate({
      target: [universeActivityGrid.entityType, universeActivityGrid.entityId],
      set: { hours, fetchedAt: sql`now()` },
    });
}

async function refresh(
  _payload: unknown,
  { abortSignal }: JobHelpers,
): Promise<{
  due: number;
  stored: number;
  failed: number;
  rateLimited: boolean;
  deleted: number;
}> {
  const deleted = await deleteUnused();
  const due = await dueEntities();
  let stored = 0;
  let failed = 0;
  let rateLimited = false;

  for (const [index, entity] of due.entries()) {
    if (index > 0) {
      // An abort rejects the wait; the check below then ends the run.
      await sleep(apertureConfig.ACTIVITY_GRID_REQUEST_INTERVAL_MS, undefined, {
        signal: abortSignal,
      }).catch(() => {});
    }
    // Set when the server shuts down, which waits for running jobs.
    if (abortSignal?.aborted) break;

    let hours: ActivityGrid | null;
    try {
      hours = await weeklyActivity(entity.entityType, entity.entityId);
    } catch (err) {
      if (err instanceof ZkbRateLimitError) {
        jobLog.warn('activity_grid.rate_limited', { retryAfterSeconds: err.retryAfterSeconds });
        rateLimited = true;
        break;
      }
      failed++;
      jobLog.warn('activity_grid.fetch_failed', {
        entityType: entity.entityType,
        entityId: entity.entityId.toString(),
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    await store(entity, hours);
    stored++;
  }

  return { due: due.length, stored, failed, rateLimited, deleted };
}

export const activityGridRefresh: JobModule = {
  name: NAME,
  cron: apertureConfig.ACTIVITY_GRID_REFRESH_CRON,
  // Keeps an on-demand run from doubling the request rate of the scheduled one.
  queue: ZKB_QUEUE,
  // The next run picks up whatever a failed one left.
  maxAttempts: 1,
  run: withInstrumentation(NAME, refresh),
};
