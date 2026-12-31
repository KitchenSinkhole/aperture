## transfer.ts

**Purpose:** Map JSON import/export — serialise a map's state to a versioned document and merge such a document back into an existing map.
**File:** `src/lib/map/transfer.ts`

---

### MAP_EXPORT_VERSION
`number` constant (`2`) stamped into every export and carried (unchecked beyond being a number) on import. v2 replaced the per-connection `isEol` boolean with the `eolStage` enum (`none`/`eol`/`critical`); `eol_at` is stamped to now on import when `eolStage !== 'none'`.

---

### mapExportSchema
Zod schema validating an import file. Shape: `{ version, map: { name, scope, type, deleteExpiredConnections, deleteEolConnections, trackAbyssalJumps, autoEolConnections }, systems[], connections[], signatures[], notes[] }`. `autoEolConnections` is optional + defaults `false`. Each connection carries `isStatic` (optional + defaults `false`, so pre-0032 export files still import) `sourceBubbled`/`targetBubbled` (optional + defaults `false`, so pre-0065 export files still import), and `eolSource` (optional, nullable). Each signature carries `classKind` (`signature`/`anomaly`, optional + defaults `null`, so export files predating the class-kind column still import). `notes` is optional + defaults `[]` (export files predating map notes still import); each note is `{ title, content, severity, locked, positionX, positionY }`, with title/content bounded by the same length limits as the note create route. Arrays are bounded defensively; `notes` is capped at `MAX_NOTES_PER_MAP`, the per-map ceiling `createNote` enforces, so any export passes this schema. System/connection `id` fields are **export-local** strings used only for in-file referencing (connections reference `systems[].id`; wormhole signatures reference `connections[].id`); they are not trusted as DB ids on import.

**Exported type:** `MapExportFile = z.infer<typeof mapExportSchema>`.

---

### buildMapExport(mapId: bigint): Promise<MapExportFile>
Reads the map's metadata + four behaviour toggles, its visible `ap_map_system` rows (including `intel_notes`), all `ap_map_connection` rows, the `ap_map_signature` rows in visible systems, and all `ap_map_note` rows, into a `MapExportFile`. Omits timestamps, DB ids (beyond export-local references) and note attribution.

**Throws:** `Map not found.` if the map is missing or soft-deleted (callers gate `map_export` first).
**Returns:** the export document.

---

### importMapData(args): Promise<ActionResult<ImportResult>>
Merges a validated `MapExportFile` into an existing map under one `db.transaction`, mirroring `bulkSignatures.ts`: each row is one `commitMapEvent` call sharing the outer `tx` (one `ap_map_event` + realtime echo per row). Systems upsert on `(map_id, system_id)` (setting position/alias/tag/status/intelNotes/locked + `visible=true`); connections insert with endpoints remapped from export-local system ids, keeping the file's `eolSource` (an `eol`/`auto` row stays `auto`); a non-`none` stage with no `eolSource` lands as `observed`, `auto` on any stage other than `eol` lands as `observed`, and a `none` stage never lands as `auto` (it becomes NULL); signatures reuse `createSignature(tx)` with `expiresAt = now + SIGNATURE_DEFAULT_TTL_MS` and `mapConnectionId` remapped; notes reuse `createNote(tx)`, so the importing character becomes each note's creator and last editor. The map's own metadata/toggles are not modified.

**Parameters:**
- `mapId` — target map (the open map; `map_import` checked by the caller).
- `characterId` — audit FK for every emitted event.
- `data` — the validated `MapExportFile`.

**Returns:** `{ ok: true, data: { summary: { systems, connections, signatures, notes }, payloads: MapEventPayload[] }, eventId: 0 }` — the bulk shape (`eventId` 0; consumers read `data.payloads[].eventId`). Any row failure rolls back the whole batch and yields `{ ok: false, error }`, including a merge that would take the target map past `MAX_NOTES_PER_MAP` notes.

**Notes:** Rows whose remapped endpoints don't resolve (a partial/edited file) are skipped, not fatal. Re-importing is idempotent for systems (upsert) but appends connections and notes (no natural unique key).

**Exported types:** `ImportSummary`, `ImportResult`.
