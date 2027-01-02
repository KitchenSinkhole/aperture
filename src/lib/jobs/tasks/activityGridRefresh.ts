import { setTimeout as sleep } from 'node:timers/promises';
import { and, eq, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import type { JobHelpers } from 'graphile-worker';
import { apertureConfig } from '../../../../aperture.config';
import { db } from '@/db/client';
import { apMap, apMapSystem, universeActivityGrid } from '@/db/schema';
import { weeklyActivity, ZkbRateLimitError } from '@/lib/integrations/zkb';
import { getLogger } from '@/lib/log/logger';
import type { ActivityGrid } from '@/types';
import { ZKB_QUEUE } from '../queues';
import { withInstrumentation } from '../withInstrumentation';
import type { JobModule } from '../registry';

const NAME = 'activity-grid-refresh';

const jobLog = getLogger('job');

/** The systems whose grids somebody could look at: those shown on a live map. */
const inUse = db
  .selectDistinct({ systemId: apMapSystem.systemId })
  .from(apMapSystem)
  .innerJoin(apMap, eq(apMap.id, apMapSystem.mapId))
  .where(and(eq(apMapSystem.visible, true), isNull(apMap.deletedAt)))
  .as('in_use');

const sameSystem = eq(universeActivityGrid.systemId, inUse.systemId);

async function deleteUnused(): Promise<number> {
  const rows = await db
    .delete(universeActivityGrid)
    .where(
      and(
        lt(
          universeActivityGrid.fetchedAt,
          sql`now() - make_interval(days => ${apertureConfig.ACTIVITY_GRID_RETENTION_DAYS})`,
        ),
        notExists(db.select({ one: sql`1` }).from(inUse).where(sameSystem)),
      ),
    )
    .returning({ systemId: universeActivityGrid.systemId });
  return rows.length;
}

async function dueSystems(): Promise<number[]> {
  const rows = await db
    .select({ systemId: inUse.systemId })
    .from(inUse)
    .leftJoin(universeActivityGrid, sameSystem)
    .where(
      or(
        isNull(universeActivityGrid.fetchedAt),
        lt(
          universeActivityGrid.fetchedAt,
          sql`now() - make_interval(hours => ${apertureConfig.ACTIVITY_GRID_MAX_AGE_HOURS})`,
        ),
      ),
    )
    // Random among the never fetched, so systems that keep failing cannot hold
    // the front of the queue for good.
    .orderBy(sql`${universeActivityGrid.fetchedAt} asc nulls first`, sql`random()`)
    .limit(apertureConfig.ACTIVITY_GRID_REFRESH_BATCH);
  return rows.map((row) => row.systemId);
}

async function store(systemId: number, hours: ActivityGrid | null): Promise<void> {
  await db
    .insert(universeActivityGrid)
    .values({ systemId, hours })
    .onConflictDoUpdate({
      target: universeActivityGrid.systemId,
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
  const due = await dueSystems();
  let stored = 0;
  let failed = 0;
  let rateLimited = false;

  for (const [index, systemId] of due.entries()) {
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
      hours = await weeklyActivity(systemId);
    } catch (err) {
      if (err instanceof ZkbRateLimitError) {
        jobLog.warn('activity_grid.rate_limited', { retryAfterSeconds: err.retryAfterSeconds });
        rateLimited = true;
        break;
      }
      failed++;
      jobLog.warn('activity_grid.fetch_failed', {
        systemId,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    await store(systemId, hours);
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
