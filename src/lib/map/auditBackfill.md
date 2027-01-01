## auditBackfill.ts

**Purpose:** Brings the audit columns of stored map events (`subject_id`, `system_ids`, `changed`, `search_text`, `audit.prev`, `audit.tags`) in line with their payloads and their subjects' history.
**File:** `src/lib/map/auditBackfill.ts`

Carries no `server-only`: `scripts/audit-backfill.ts` runs it under bare tsx.

---

### runAuditBackfill(options?: AuditBackfillOptions): Promise<AuditBackfillTotals>
Walks each map's events oldest first in keyset batches, folds what is known of every subject, and rewrites the rows whose columns differ, one `UPDATE` per batch, each its own transaction. Safe to run while the map is in use, and to interrupt and run again: every run reads all events except drags and writes only what is missing or renders differently, so it also applies a changed field label to old rows.

- Writes only the five audit columns, never the event itself. Previous values, tags and jumps that `audit` already holds are kept.
- `audit.prev` is filled only from what the subject's earlier events state. A field no earlier event states has no key.
- `audit.tags` is filled with the tags the systems of an event had once it happened, as far as their earlier events state them.
- A note's previous title is recorded only where the title changed. A previous `trackAbyssalJumps` of true is never recorded, because migration 0069 cleared the toggle without an event.
- A `system.added` that carries no `intelNotes` makes the system's intel note unknown until an event states it again, because such an event can stand for a map import that overwrote the note.
- A payload that cannot be read gets its kind as search text, unless it already has some, and makes everything known about its subject unknown again.
- Position-only updates are never read.

**Options:**
- `mapIds` — limit the run to these maps; all maps by default.
- `batchSize` — events per round trip, 1000 by default.
- `onProgress({ mapId, totals })` — called after every batch.

**Returns:** `{ scanned, updated, rejected }`: events read, rows written, and unreadable payloads by kind.

### Depends On
- `parseStoredMapEvent`, `isPositionOnlyEvent` (`storedMapEvent.ts`)
- `auditSystemIds` (`auditDescribe.ts`)
- `eventAuditColumns`, `readMapSystems` (`mutations/core.ts`), the mapping new events are written with
