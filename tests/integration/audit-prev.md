## audit-prev.test.ts

**Purpose:** Proves the update wrappers record the previous value of each changed field in `audit.prev`, and that the audit columns and descriptor use it.
**File:** `tests/integration/audit-prev.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds a synthetic region, constellation, three systems, one wormhole type and one type with no wormhole code, and a throwaway map with two connections.

### Covers
- System, connection, signature and note updates store prior values under their canonical keys, and the descriptor renders them as `from`.
- An old alias and a replaced mass stay in `search_text`; the far end a signature was relinked or unlinked from is in `system_ids` and `search_text`.
- A bubble edit records only the edited end. A previous type with no wormhole code is left out.
- A note update records `prev.title` only when the title really changed.
- A system or note drag stores no `audit`.
- An edit joined to an outer transaction sees that transaction's earlier write, and concurrent edits each record the value they replaced.
- The raw `pg_notify` message carries no previous value.
