## map_event.ts

**Purpose:** The `ap_map_event` table — the append-only, monthly-partitioned audit log that is the single source of every map mutation and the trigger point for realtime fan-out.
**File:** `src/db/schema/ap/map_event.ts`

---

### apMapEvent
`pgTable('ap_map_event', …)`:
- `id` — `bigserial`.
- `map_id` — `bigint` FK → `ap_map.id` `ON DELETE CASCADE` (cascade propagates into partitions).
- `character_id` — `bigint` FK → `ap_character.id` `ON DELETE SET NULL` — audit survives character erasure.
- `occurred_at` — `timestamptz`, required. **Partition key.**
- `kind` — `text`, required; references the `ap_event_kind` catalog by value.
- `payload` — `jsonb`, nullable.
- Audit-log columns (migration 0079), written by `commitMapEvent`. All keep their defaults on a position-only update, which the log never shows:
  - `subject_id` — `bigint`, nullable, no FK (the subject may be hard-deleted). Id of the system, connection, signature or note the event is about; NULL for map and access events.
  - `system_ids` — `bigint[]`, required, default `{}`. Every `ap_map_system` id the event touches.
  - `changed` — `text[]`, required, default `{}`. Canonical keys of the changed fields (`AuditFieldKey`).
  - `search_text` — `text`, nullable. Lower-cased plain text of everything the audit row renders except time, actor and an API token's owner.
  - `audit` — `jsonb`, nullable. Audit extras that must not be broadcast (`AuditExtras`): `prev`, the raw previous value of each changed field, `tags`, the map tags its systems had by `ap_map_system` id, and on `connection.delete` `jumps`, the connection's logged jumps.
- `actor_erased` — `boolean`, required, default `false` (migration 0080). Set by a trigger when the FK clears `character_id`, so an event with no character is a deleted pilot's if set and automation's if not. Events cleared before migration 0080 are not marked.

**Primary key:** composite `(id, occurred_at)` — Postgres requires the partition key in the PK.

**Indexes:** btree `(map_id, subject_id, occurred_at)` where `subject_id` is set; GIN on `system_ids`, on `changed`, and on `search_text` (trigram, needs the `pg_trgm` extension). `(map_id, occurred_at DESC)` and `(character_id, occurred_at DESC)` exist in the migration only.

### Partitioning & trigger (migration-managed)
Drizzle cannot emit partitioned DDL, so `0004_map_schema.sql` hand-writes:
- `CREATE TABLE … PARTITION BY RANGE (occurred_at)` + `partman.create_parent(...)` for monthly partitions.
- `fn_map_event_notify()` + trigger `tg_map_event_notify` (`AFTER INSERT … FOR EACH ROW`) that runs `pg_notify('map:'||map_id, payload)`. No other column is published.

`0080_audit_actor_erased.sql` adds `fn_map_event_actor_erased()` + trigger `tg_map_event_actor_erased` (`BEFORE UPDATE OF character_id … FOR EACH ROW`), which sets `actor_erased` when the id becomes NULL.

This `.ts` definition carries the columns, FKs and audit indexes; partitioning, the triggers and the two indexes above live in the migration.
