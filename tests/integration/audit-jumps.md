## audit-jumps.test.ts

**Purpose:** Proves a `connection.delete` event keeps the connection's logged jumps in `audit.jumps` and broadcasts none of them.
**File:** `tests/integration/audit-jumps.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds one user and character, a synthetic region, constellation, three systems and a ship type, and a throwaway map opted in to both reaper crons. Running those crons also reaps any other due connection in the database and adds `ap_job_run` rows. `readConnectionJumps` is wrapped so one chosen connection can fail to read; every other call is the real one.

### Covers
- A user delete, the EOL cron and the 48h cron each store the jumps newest first as `{ c, s, m, t }`, with null pilot and ship when unattributed.
- Only the deleted connection's jumps are kept; one that was never jumped stores an empty list.
- 501 logged jumps keep the newest 500.
- The raw `pg_notify` message equals the stored payload, which has the endpoints and the death snapshot and no jumps.
- Removing a system stores the death snapshot and jumps of each abyssal link it deletes, both for a wormhole retyped to abyssal and for a wormhole jump folded onto an abyssal link.
- A removal with two such links commits both deletes and the `system.removed`, or nothing when the second delete fails.
- Removing both ends of a link at the same time succeeds and deletes the link once.
- A client folding the broadcasts ends with the systems and connections a reload gives; re-adding the system brings no abyssal link back and a wormhole elsewhere is untouched.
