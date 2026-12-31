## audit-jumps.test.ts

**Purpose:** Proves a `connection.delete` event keeps the connection's logged jumps in `audit.jumps` and broadcasts none of them.
**File:** `tests/integration/audit-jumps.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds one user and character, a synthetic region, constellation, two systems and a ship type, and a throwaway map opted in to both reaper crons. Running those crons also reaps any other due connection in the database and adds `ap_job_run` rows.

### Covers
- A user delete, the EOL cron and the 48h cron each store the jumps newest first as `{ c, s, m, t }`, with null pilot and ship when unattributed.
- Only the deleted connection's jumps are kept; one that was never jumped stores an empty list.
- 501 logged jumps keep the newest 500.
- The raw `pg_notify` message equals the stored payload, which has the endpoints and the death snapshot and no jumps.
