## map-import-export.test.ts

**Purpose:** Integration coverage for map JSON export and merge-import (`buildMapExport` / `importMapData` / `mapExportSchema`), asserting the round-trip remaps every export-local reference onto the target map's fresh rows.
**File:** `tests/integration/map-import-export.test.ts`

Gated on `RUN_DB_TESTS=1`. Scoped to its own maps (matched by name) and `98042xxx` universe rows, removed in `beforeAll` and `afterAll`. The source map holds two systems (one with alias/intel/status), a wormhole connection, a wormhole sig bound to it, a gas sig, and a locked note.

Cases:
1. **export**: `buildMapExport` carries the map metadata, both systems with their intel, the connection with export-local endpoint ids, the WH sig referencing the export-local connection id, and the note's title/content/severity/locked/position.
2. **import**: `importMapData` into a fresh map reports `{ systems: 2, connections: 1, signatures: 2, notes: 1 }` with one payload per row; connection endpoints and the WH sig's system + connection land on the target's new ids, and the note row matches the exported note.
3. **legacy file**: a file with no `notes` key parses with `notes` defaulted to `[]`.
4. **partial file**: a connection whose endpoint references a system absent from the file is skipped, not fatal.
