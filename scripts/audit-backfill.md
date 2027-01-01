## audit-backfill.ts

**Purpose:** CLI entry point (`pnpm audit:backfill`) that fills the audit columns of map events stored without them.
**File:** `scripts/audit-backfill.ts`

Loads `.env` via `@next/env`, calls `runAuditBackfill()` from `src/lib/map/auditBackfill.ts` over every map, prints progress every two seconds and a summary with any unreadable payloads by kind, and closes the pool. Exits non-zero on failure. Can run against a live database; an interrupted run is resumed by running it again, and a run with nothing left prints "Nothing to do".
