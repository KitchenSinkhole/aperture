import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { apSdeState } from '@/db/schema';
import {
  fetchLatestSdeManifest,
  recordSdeFailure,
  SDE_BUILD,
  SDE_RELEASE_DATE,
  stargatesLackPositions,
} from '@/lib/sde/ingest';
import { SDE_QUEUE } from '../queues';
import { runSdeIngestChild, type SdeIngestOverride } from '../sdeIngestChild';
import { withInstrumentation } from '../withInstrumentation';
import type { JobModule } from '../registry';

/**
 * Daily cron: checks CCP's `latest.jsonl` manifest against `ap_sde_state`,
 * and when a newer build has been published, or the current one was loaded
 * without stargate positions, ingests it through the Stage 2
 * child-process wrapper (same isolation as the on-demand `sde-ingest` task).
 * A failed gate (`SdeFormatError`/`SdeGateError` inside the child) never
 * reaches this handler as a partial write — `runIngest` writes nothing until
 * every gate passes — so a failure here always means the database is
 * unchanged and still serving the prior build.
 *
 * `12:15` UTC: shortly after the ~11:29 UTC window CCP publishes builds in,
 * outside the `CCP_SSO_DOWNTIME` back-off.
 */

const NAME = 'sde-refresh';

/** Row-existence fallback for a deployment upgrading in place without a prior `ap_sde_state` write. */
async function ensureStateRow(): Promise<SdeIngestOverride> {
  const [row] = await db
    .select({ build: apSdeState.currentBuild, releaseDate: apSdeState.currentReleaseDate })
    .from(apSdeState)
    .where(eq(apSdeState.id, 1));
  if (row?.build != null) {
    return { build: row.build, releaseDate: row.releaseDate ?? SDE_RELEASE_DATE };
  }
  await db
    .insert(apSdeState)
    .values({ id: 1, currentBuild: SDE_BUILD, currentReleaseDate: SDE_RELEASE_DATE })
    .onConflictDoNothing();
  return { build: SDE_BUILD, releaseDate: SDE_RELEASE_DATE };
}

interface RefreshResult {
  latestBuild: number;
  currentBuild: number;
  refreshed: boolean;
  counts?: Record<string, number>;
}

async function refresh(): Promise<RefreshResult> {
  const current = await ensureStateRow();
  const currentBuild = current.build;

  let manifest: { build: number; releaseDate: string };
  try {
    manifest = await fetchLatestSdeManifest();
  } catch (err) {
    // A check that never reached its comparison is a failure worth naming in
    // `/setup`; `checked_at` stops advancing, which is what the banner reads.
    await recordSdeFailure(err instanceof Error ? err.message : String(err));
    throw err;
  }

  const behind = manifest.build > currentBuild;
  // Just after an upgrade the build is current but was loaded without gate
  // positions, and FC's next one can be weeks away.
  const target = behind ? manifest : (await stargatesLackPositions()) ? current : null;
  await db
    .update(apSdeState)
    .set({
      latestBuild: manifest.build,
      latestReleaseDate: manifest.releaseDate,
      checkedAt: new Date(),
      // `coalesce` holds the timestamp of the check that first saw the gap
      // across every later check, so the grace window measures the age of the
      // gap rather than the age of the most recent check.
      behindSince: behind ? sql`coalesce(${apSdeState.behindSince}, now())` : null,
      // A converged check is the only thing that retires a failure on a healthy
      // deployment: the steady state ingests nothing, so `recordSdeIngestSuccess`
      // never runs and a transient blip would otherwise stand in `/setup` forever
      // and accumulate into a counter that is no longer consecutive. When an
      // ingest follows, it owns the outcome, so leave it alone.
      ...(target ? {} : { failedAt: null, failureReason: null, consecutiveFailures: 0 }),
    })
    .where(eq(apSdeState.id, 1));

  if (!target) {
    return { latestBuild: manifest.build, currentBuild, refreshed: false };
  }

  try {
    const result = await runSdeIngestChild({ build: target.build, releaseDate: target.releaseDate });
    return { latestBuild: manifest.build, currentBuild, refreshed: true, counts: result.counts };
  } catch (err) {
    await recordSdeFailure(err instanceof Error ? err.message : String(err));
    throw err;
  }
}

export const sdeRefresh: JobModule = {
  name: NAME,
  cron: '15 12 * * *',
  queue: SDE_QUEUE,
  // A build CCP published is still there tomorrow, so the daily tick is the
  // retry. Grinding a failing ~100MB ingest for hours holds the shared SDE
  // queue against `sde-ingest` and `csv-ingest` for no gain.
  maxAttempts: 2,
  run: withInstrumentation(NAME, refresh),
};
