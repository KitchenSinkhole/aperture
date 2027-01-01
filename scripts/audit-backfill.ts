import { loadEnvConfig } from '@next/env';

// Load .env before any env-reading import.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

const PROGRESS_EVERY_MS = 2000;

async function main() {
  const { pool } = await import('@/db/client');
  const { runAuditBackfill } = await import('@/lib/map/auditBackfill');

  const started = Date.now();
  let lastReport = started;
  const totals = await runAuditBackfill({
    onProgress: ({ mapId, totals: { scanned, updated } }) => {
      if (Date.now() - lastReport < PROGRESS_EVERY_MS) return;
      lastReport = Date.now();
      console.log(`map ${mapId}: ${scanned} events read, ${updated} filled so far`);
    },
  });

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    totals.updated === 0
      ? `Nothing to do: ${totals.scanned} events read in ${seconds}s, all up to date.`
      : `Filled ${totals.updated} of ${totals.scanned} events read in ${seconds}s.`,
  );
  const rejected = Object.entries(totals.rejected);
  if (rejected.length > 0) {
    console.log('Unreadable payloads, searchable by kind only:');
    for (const [kind, count] of rejected) console.log(`  ${kind.padEnd(20)} ${count}`);
  }
  await pool.end();
}

main().catch((err) => {
  console.error('audit:backfill failed:', err);
  process.exit(1);
});
