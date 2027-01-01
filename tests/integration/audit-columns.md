## audit-columns.test.ts

**Purpose:** Proves `commitMapEvent` writes `subject_id`, `system_ids`, `changed` and `search_text` beside each event and broadcasts none of them.
**File:** `tests/integration/audit-columns.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds a synthetic region, constellation and two systems, and a throwaway map.

### Covers
- System, connection, signature and note events carry the four columns, with system names resolved in `search_text` and each changed key listed once.
- The tags of the time are stored with an event, stay through a retag, removal and re-add, and are found by class and tag and shown as each tag scheme has it.
- A map event has search text and no subject.
- A system or note drag keeps the column defaults.
- A system placed earlier in the same uncommitted transaction resolves by name.
- The raw `pg_notify` message equals the event payload exactly.
- Every event of a bulk signature paste carries the columns and shares one transaction id.
