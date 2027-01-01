## core.ts

**Purpose:** The single canonical commit primitive every map mutation flows through — one `INSERT INTO ap_map_event` per change, which the `tg_map_event_notify` trigger fans out on `map:<map_id>`.
**File:** `src/lib/map/mutations/core.ts`

---

### commitMapEvent<K extends MapEventKind>(args: CommitMapEventArgs<K>): Promise<ActionResult<MapEventPayload>>
Opens a `db.transaction` (or joins `args.tx` if passed), pre-allocates the next `ap_map_event.id` from the table sequence (via `pg_get_serial_sequence`), runs `args.mutate(tx, eventId, audit)` for the row write(s), builds `{ kind, eventId, ...patch }`, validates it against `mapEventPayloadSchema`, reads the names, classes and tags of the systems the event touches on the same transaction, after the change, and inserts exactly one `ap_map_event` row with that explicit id. The pre-allocated `eventId` is embedded in the payload *before* the insert so the trigger's notify carries it (the client dedupe key).

The same insert fills the audit columns `subject_id`, `system_ids`, `changed` (distinct canonical field keys) and `search_text` from the event's audit descriptor (`src/lib/map/auditDescribe.ts`). A position-only update has no descriptor and leaves them at their defaults. The `audit` column stores what `mutate` recorded in its `audit` argument, `{ prev?, jumps? }`, and `tags`, the tags of those systems by id when any has one, or null when there is none of these; `system_ids`, `search_text` and the change list cover the previous values too, but not the jumps. None of the five is part of the broadcast payload.

Side effects: one event-row insert (the trigger fires `pg_notify`); nothing else — no app-level `pg_notify`, no dual-write. After the insert succeeds it calls `recordMapEvent(kind)` (`map_events_total{task=kind}`, the canonical activity signal). A throwing `mutate` or a payload that fails validation rolls back the active transaction; in standalone mode it surfaces as `{ ok: false }`, in joined-tx mode the error re-throws so the caller's outer transaction aborts.

**Parameters:**
- `args.mapId` — `ap_map_event.map_id` (bigint).
- `args.characterId` — audit FK (`character_id`), `null` when the actor was erased.
- `args.kind` — one of the 12 `MapEventKind` discriminators.
- `args.mutate(tx, eventId, audit)` — performs the row write(s) inside the transaction and returns the patch body (`MapEventPatch<K>` — everything except `kind`/`eventId`). `audit` is an empty `AuditExtras` (`src/types/index.ts`) to fill in: an update sets `audit.prev` to the raw previous value of each field it changes, read on `tx`. A key with a null value means the field was empty, so a value that is not known is left out. A connection delete sets `audit.jumps` to the connection's logged jumps.
- `args.tx` *(optional)* — a caller-owned `Tx` from an outer `db.transaction`. When present, the helper skips its own transaction wrapper and runs on this tx; failures throw so the outer batch rolls back. Used by `bulkSignatures.ts` to commit N events atomically.

**Returns:** `{ ok: true, data, eventId }` with the validated `MapEventPayload`, or `{ ok: false, error }` (standalone mode only — in joined-tx mode failures throw). `error` comes from `mutationError`.

---

### mutationError(err: unknown, fallback: string): string
The text a client gets for a failed mutation: the error's own message, `fallback` for a thrown non-error, and a fixed sentence for a failed query, whose message would list its parameters. A failed query is logged with its SQL and the database's message, without parameters. Callers that catch a joined-tx failure use it too where the transaction can delete connections.

---

### eventAuditColumns({ payload, occurredAt, prev?, tags?, systems }): { subjectId, systemIds, changed, searchText } | null
The audit columns derived from an event's descriptor, null for a position-only update. `systems` holds the ids `auditSystemIds` returns for the event, and `tags` the tags they had. `commitMapEvent` and the audit backfill both write this mapping.

---

### readMapSystems(exec, mapSystemIds: Iterable<string>): Promise<Map<string, AuditSystem & { tag: string | null }>>
Name, class label and current tag by stringified `ap_map_system` id, read on `exec` (the pool handle or an open transaction). Ids with no row are absent.

---

### type Tx
The Drizzle transaction handle used by `commitMapEvent` and its callers. Exported so bulk orchestrators can declare `tx: Tx` parameters of their own. Defined as `Parameters<Parameters<typeof db.transaction>[0]>[0]`.

### type ActionResult<T>
`{ ok: true; data: T; eventId: number } | { ok: false; error: string }` — the shared discriminated result for every mutation pathway (Server Actions and JSON API routes). Re-exported from `src/types/index.ts`.

### type CommitMapEventArgs<K>
The argument bag for `commitMapEvent` (see parameters above).

### enqueueWebhookDispatch(mapId: bigint, eventId: number, occurredAt?: Date): Promise<void>
Fire-and-forget enqueue of the `webhook-dispatch` graphile-worker job for one committed event, guarded by a cheap `ap_map_webhook` EXISTS check (no traffic for webhook-less maps). The job carries the event's exact `occurred_at`, which the dispatcher needs to find it; a caller that committed in joined-tx mode omits `occurredAt` and it is read from the committed row (no job when the row is missing). Failures are logged and swallowed. Normally called internally by `commitMapEvent` (standalone mode); exported so orchestrators that run in joined-tx mode — which skips the per-commit enqueue — can re-fire it for selected events after their outer transaction commits (e.g. `addSystemWithStargateLinks` enqueues only the `system.added` event).

### Notes
- **No `import 'server-only'`.** This module is the low-level commit primitive consumed by the high-level mutation wrappers (`signatures.ts` / `connections.ts` / `systems.ts` — all of which carry the guard) AND by the graphile-worker tasks under `src/lib/jobs/tasks/`, which run under plain Node (no React `react-server` export condition) and would crash on the bare `server-only/index.js` throw. The client-bundle guard lives at the wrapper layer instead, which is the API surface a Client Component might mistakenly reach for.
- **Webhook enqueue.** After the event-insert transaction commits (standalone mode only — joined-tx mode skips this, see below), the helper enqueues a `webhook-dispatch` graphile-worker job carrying `{ mapId, eventId, occurredAt }` *iff* the kind is not audit-only (`AUDIT_ONLY_EVENT_KINDS`) and `ap_map_webhook` has at least one row for the map (cheap EXISTS guard, backed by `ap_map_webhook_map_id_idx`). The enqueue is fire-and-forget: failure (missing `graphile_worker` schema, transient DB error, …) is logged (structured logger [[logger]], `warn`) and swallowed so webhook delivery never blocks the mutation. Joined-tx mode (`args.tx` present) skips enqueue because the outer transaction has not yet committed — dispatching there could race with rollback.
