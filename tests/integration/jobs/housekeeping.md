## housekeeping.test.ts

**Purpose:** Integration coverage for the map housekeeping crons: `signatureReap`, `eolExpiry`, `expiredConnections` and `mapPurge`, each invoked directly against real Postgres.
**File:** `tests/integration/jobs/housekeeping.test.ts`

Gated on `RUN_DB_TESTS=1`. Scoped to two maps (`jobs-active-map` on the defaults, `jobs-optout-map` with both connection reapers off) and `98110xxx` universe rows, removed before and after the run. Each row-level delete is asserted both as a missing row and as a stored `ap_map_event` of the right kind, which is what the `pg_notify` trigger fires from.

Cases:
- **signatureReap**: expired sigs go and emit `signature.delete`; sigs on a soft-deleted map are skipped.
- **eolExpiry**: per-stage clocks from `eol_at` (`eol`, `critical`, manual `expired`), stale rows die and fresh ones survive. An `auto` estimate past the `eol` clock survives, as does a stale EOL on the opt-out map. The `eol_reaped` payloads carry the full death snapshot (birth, mass, roll state, `lastAliveAt` no earlier than a logged jump), and `ap_job_run.notes` counts the deletes.
- **expiredConnections**: wormhole and abyssal connections older than 48h go on the opted-in map only, as `expired_swept`.
- **mapPurge**: maps past the deletion grace window are hard-deleted; recent soft-deletes stay.
