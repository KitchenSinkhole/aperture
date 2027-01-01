# Audit Console

**Goal:** Replace the in-map audit dialog with a full audit page at `/map/<id>/audit` whose search, filters, time controls and per-entity lifespan view can pinpoint any event among millions.

**References:** CLAUDE.md: exactly one `INSERT INTO ap_map_event` per mutation (and its exception for a column that never crosses the wire), history lives in `ap_map_event`, the WebSocket is broadcast-only, shared types live in `src/types/index.ts`, Zod at boundaries, all time columns `timestamptz`.
- `src/db/schema/ap/map_event.md`, `src/lib/map/mutations/core.md` (`commitMapEvent`, the single insert site)
- `src/lib/realtime/protocol.md` (`mapEventPayloadSchema`, the kind vocabulary)
- `src/lib/auth/blackout.md` (actor hiding)
- **Design reference:** `docs/plans/audit-console/Main.dc.html`, `Trace.dc.html`, `Controls.dc.html`. These are the approved mock-ups, kept as source: read them for layout, labels, colours and sample rows. They load a canvas runtime (`./support.js`) and do not open standalone in a browser. The template between `<x-dc>` tags is the markup; the `<script type="text/x-dc">` block is mock logic over invented data, not code to port.

---

## What is wrong today

Measured on a live map with about two million events, roughly 11k a day:

- **Search does not match what is shown.** `q` runs `ILIKE` over five raw payload keys. The Detail text is rendered after the query from resolved names, so a system name finds only its `system.added` rows and none of the signature or connection events in it. A wormhole type shown in Detail found nothing.
- **Search is slow.** 2.5 to 9 s per search: a sequential `ILIKE` over `jsonb` across every partition.
- **Every first page costs about 1 s**, because `listAuditActors` runs a `GROUP BY` over the whole map on each first page, including each 3 s auto-refresh tick.
- **Time is coarse.** From and To are date-only and local. The When column is relative and goes negative when the browser clock trails the server.
- **No sort**, newest first only. No way to follow one entity through its life.
- **Noise.** A signature paste writes one row per signature (the newest 100 rows were 22 actions). "Deletions only" is dominated by the signature reaper.
- **Unused data.** `connection.delete` carries a death snapshot (cause, age, mass, EOL) that the log never shows.
- **Bugs.** Markdown markers leak into Detail. Auto-refresh replaces the row list and drops pages loaded with "Load more".

---

## Design

### Decisions

- **The audit log moves to its own page.** The dialog and its API are deleted, not kept as a lighter twin. Two surfaces would mean two query paths, and the simple one would either keep today's search semantics or need the whole new backend anyway. The toolbar "Audit log" button becomes a link that opens the page in a new tab, so the map stays open. Quick access from the map comes from context-menu "History" links that deep-link into the lifespan view (Stage 18).
- **Automation is hidden by default.** A URL with no `q` parameter means the query `-source:automation`. An explicit empty `q=` means no filters.
- **The default range is the last 24 hours.** Every query is bounded by a range unless the user picks "All".
- **Sorting is by time only**, newest or oldest first. Other columns are narrowed with filters and facet counts.
- **Bursts are grouped in the client**, not stored.

### Page and URL

- `/map/<id>/audit` is the log. `/map/<id>/audit/trace/<type>/<subjectId>` is the lifespan of one entity, `type` being `system`, `connection`, `signature` or `note`.
- Both are gated by the `audit_view` capability, like the API. A viewer without it gets the same not-found state the map page uses.
- The view is fully encoded in the URL so it can be shared: `q` (the query string), `range` (a preset) or `from` + `to` (ISO instants), `zoomed` beside `from` + `to` (the range "Reset zoom" goes back to: a preset or `<from>/<to>`; the API has no use for it), `sort=asc`, `tz=local`, `group=off` (bursts not grouped), `event=<id>` (the open detail panel). Defaults are omitted. Live is not part of the view: it is off whenever the page opens.
- The trace page keeps its own parameters: `signatures=off`, `jumps=off`, `nearby=on` (the include toggles; `jumps` only takes the jumps out of the timeline, and the API has no use for it) and `tz=local`.
- Page layout follows `Main.dc.html`: header with EVE/Local switch and Live toggle, query bar, facet row, time card with histogram, result line with "Group bursts" and sort, then the table beside a detail panel.

### Row model

Every event renders from one structured descriptor instead of a sentence, so each part is separately clickable and searchable.

| Field | Meaning |
|---|---|
| `subjectType` | `system`, `connection`, `signature`, `note`, `map`, `access` (`share.*` and `api.*` file under `access`) |
| `subjectId` | the entity's id (`payload.id`) for the first four types, else null |
| `action` | `added`, `changed` or `removed` |
| `verb`, `noun` | display words: "Added" + "signature", "Granted" + "audit-log access", "Published" + "share link" |
| `targets` | ordered chips: a signature ID, system names, a note or link title |
| `changes` | `{ key, label, from, to }` per changed field. `from` is null when the previous value is unknown |
| `note` | trailing plain text, for example "combat site" or the death facts of a removed connection |
| `systemIds` | every `ap_map_system` id the event touches |

- `action` for kinds that are not plain create/update/delete: `access.granted`, `share.created`, `api.enabled`, `api.token_created`, `map.create` are `added`. `access.revoked`, `share.revoked`, `api.disabled`, `api.token_revoked`, `map.purge` and a soft-deleting `map.delete` are `removed`. `map.update`, `map.restore`, a restoring `map.delete`, `api.scopes_changed` and `api.token_suspended` are `changed`.
- A removed connection shows its death snapshot: cause, time lived, mass and EOL at removal, hole type.
- A previous value that is known to be empty renders as a dash. A previous value that is unknown (events written before Stage 3) renders the new value alone.
- Canonical field keys, used by `changed` and by the `field:` filter: system `status`, `alias`, `tag`, `intel`, `locked`, `rally`; connection `scope`, `mass`, `size`, `eol`, `rolling`, `preserve_mass`, `static`, `bubble`; signature `group`, `type`, `name`, `leads_to`, `eol`, `notes`, `lifetime`; note `title`, `body`, `severity`, `locked`; map `name`, `settings`.
- The actor is the account main (as today) plus the acting character when it differs, shown as "as <alt>".
- Timestamps show as `MM-DD HH:MM:SS.mmm` in EVE time by default. The table never shows relative time. The detail panel shows an age computed against the server's clock, which each response carries.

### Storage

`ap_map_event` gains five columns in migration 0079. `fn_map_event_notify` publishes `NEW.payload` only, so none of them crosses the wire or counts against the 8 KB notify ceiling.

| Column | Type | Content |
|---|---|---|
| `subject_id` | `bigint` NULL | the descriptor's `subjectId` |
| `system_ids` | `bigint[]` NOT NULL DEFAULT `'{}'` | the descriptor's `systemIds` |
| `changed` | `text[]` NOT NULL DEFAULT `'{}'` | canonical keys of the changed fields |
| `search_text` | `text` NULL | lower-cased plain text of everything the row renders except time and actor |
| `audit` | `jsonb` NULL | extras that must not be broadcast: `prev` (previous values by field key) and, on `connection.delete`, `jumps` |

Indexes, created on the partitioned parent while the columns are still empty so the builds stay short:
- btree `(map_id, subject_id, occurred_at)` where `subject_id IS NOT NULL`
- GIN on `system_ids`
- GIN on `changed`
- GIN on `search_text` with `gin_trgm_ops`, which needs `CREATE EXTENSION IF NOT EXISTS pg_trgm` in the migration and in `docker/postgres/initdb/01-extensions.sql`

All five are written by `commitMapEvent` in the same insert as the event. Existing rows are filled by a re-runnable backfill script.

`audit.jumps` rescues the mass log at collapse, because `ap_map_connection_log` cascades away with the connection. It is the connection's jumps as `{ c: characterId, s: shipTypeId, m: massKg, t: ISO }` (`AuditJump`; `c` is a string, `c` and `s` can be null), newest first, 500 at most, read inside the deleting transaction. An empty list means no jump was logged; a missing key means the jumps are unknown.

### Query grammar

One query string, typed or built from chips.

- Filters are `key:value`. Keys: `actor`, `system`, `sig`, `type`, `action`, `field`, `source`. A value with spaces is quoted: `actor:"Sable Rourke"`.
- A leading `-` excludes: `-source:automation`.
- Bare words are free text. Every word must match, against `search_text` or the actor's main or acting name.
- The same key twice is OR. Different keys are AND. Exclusions are AND.
- `actor` matches the account main or any of its characters. `system` matches any system in `system_ids` by name. For both, a value that is the whole name of a pilot or system in this map's log means only that one; any other value matches every name that contains it. `sig` matches a signature ID, whole or partial. `type` is a subject type. `action` is `added`, `changed` or `removed`. `field` is a canonical field key or its label. `source` is `pilot` or `automation`, automation meaning that no pilot made the event.
- An unknown key is an error shown under the bar, not silently treated as text. `is:` is reserved for the deferred flags and is unknown for now.
- A query holds at most 20 different filters and words, 1000 characters together. Repeats count once. The API refuses a larger one with a 400.

### Time

- Presets: 15m, 1h, 3h, 6h, 24h, 3d, 7d, 30d, All.
- A custom range takes a date and a time to the second for each end, read in the selected zone. The second of an end that was typed is included whole; an end left untouched keeps its exact instant.
- Both ends of a range are inclusive, to the millisecond events are stored with. A range that should stop before an instant, such as one histogram bucket, ends 1 ms earlier.
- "Around a moment" takes one instant and a half-width (default 5 minutes). It reads pasted text; a date with dots, as the game writes it, is EVE time in either zone.
- The histogram shows event counts for the current filters in about 60 buckets, with removals marked. Clicking a bar zooms to that bucket. A zoomed view offers "Reset zoom", which goes back to the range before the first zoom.
- "Show ±5 min around this" on any event clears the filters and sets the range around it.

### API

All routes sit under `/api/map/[mapId]/audit/`, are read-only, and are gated by `audit_view` through `requireMapCapability`.

"The view" below means the URL parameters `q`, `range` or `from` + `to`, and `sort`, read with `parseAuditView`, so a request and a page URL mean the same thing: no range is the last 24 hours, `range=all` is unbounded, an absent `q` hides automation. Presets are resolved against the server's clock. A parameter or query that comes back with errors is refused with 400, never run without the broken part.

| Route | Returns |
|---|---|
| `GET events` | one keyset page for the view plus `cursor` and `limit` (default 100, max 200): `{ rows, nextCursor, now, actorsHidden? }`. An `after` cursor returns only rows newer than it, for the live tail. `auditCursor` builds one from any row, or from an instant with id `0`. |
| `GET events/[eventId]` | one event for the detail panel: `{ row, payload, audit, jumpsHidden?, now, actorsHidden? }`, with its payload as stored and its `audit` extras |
| `GET summary` | for the view: `{ total, bucketSeconds, buckets: [{ start, count, removed }], facets: { type, action, automation, pilots }, now, actorsHidden? }`. Each facet's counts are computed with that facet's own key left out of the filter: `type`, `action`, `source` for `automation` (a number of events) and `actor` for `pilots` (a number of different actors, null while actors are hidden). Buckets start at the range's start; an open end is `now`. |
| `GET suggest` | `key` (`actor`, `system`, `sig`) + `q` (here the text typed so far, not a query) + the range: `[{ value, label, hint, count }]`, 10 at most, only values with events in the range. `count` is what `key:value` alone finds there, so it can exceed what the rest of the query leaves |
| `GET trace` | the lifespan of `type` + `id`, see below. `signatures=off` leaves out the linked signatures, `nearby=on` adds everything in the end systems: `{ subject, summary, events, isNearbyCapped, stints, connection, people?, now, actorsHidden? }` |
| `GET export` | the view as a file, `format=csv` or `json` (required), 10,000 events at most, the first in the view's order. JSON is `{ now, actorsHidden?, isComplete, rows }`; the CSV cannot say that it was cut off, the menu does |

A row is the descriptor plus `id`, `occurredAt`, `kind`, `source` and, unless actors are hidden, `actor: { mainId, mainName, actingId, actingName }`, which is null for automation and for a pilot deleted since. An event whose payload cannot be read is a row with its kind as `verb`, an empty `noun`, and no subject id, targets or changes.

A view that cannot be read gives a 400 with `{ error, errors: [{ token, message }] }`.

### Lifespan trace

Layout follows `Trace.dc.html`: summary tiles, state lanes, then a timeline oldest first with quiet gaps collapsed, beside "Who touched it" and the include toggles.

- **Events** are the subject's own (by `subject_id` and kind prefix) plus, when toggled: signatures linked to a connection (default on), and everything in the end systems of a connection or inside a system (default off). Each row says which of these it is.
- **Summary tiles:** born, died (or "alive"), time lived, cause of death for a connection, number of changes, and jumps with total mass for a connection.
- **State lanes are for connections only:** mass, EOL and rolling as segments over the life, plus jump and change markers. They are folded from the create event and the updates.
- **Jumps** come from `ap_map_connection_log` for a live connection and from `audit.jumps` for a collapsed one. A connection that collapsed before Stage 5 has none, nor does an abyssal link deleted with its system before Stage 6b, and the view says so.
- **A system** persists across visibility cycles, so its trace is the whole history with each added-to-removed stint visible.
- **A signature** is traced by row id. The same in-game ID scanned again after a delete is a new subject; the `sig:` filter covers "this ID over time".

### Live

- Live off: the list, the counts and the histogram stay on the range as it was when the view was read. Nothing moves.
- Live on with a preset: a rolling window that ends now. New events join at the newest end and those older than the preset leave at the other, also when nothing new happens. The counts and the histogram cover the same window. They may trail it by half a minute, and on an idle map they are read no more often than one histogram bucket passes.
- "All" and a custom range that ends ahead have no moving start, so they only gain events.
- While the list is scrolled away from its newest end the window is held: nothing leaves, and new events wait behind a counter. Going back to the newest end, or clicking the counter, catches up.
- Turning Live off freezes the window where it is.

### Blackout

While Blackout restricts the viewer, every route runs with actors hidden, as the feed does today: rows carry no actor, `actor:` filters are ignored and the bar says so, free text does not match actor names, actor suggestions are empty, the trace has no "Who touched it", exports have no actor columns, and the event detail drops payload keys that name a character.

A connection's jumps are withheld whole from a restricted viewer, as the mass-log route and the socket do: no time, ship, mass, count or total of them, in the trace of a live or a collapsed connection and in the event detail. The answer says they are hidden, which is not the same as none logged or none stored.

When Blackout starts or lifts while the page is open, the page reads its whole view again from the start. Losing the scroll position is accepted.

### Deferred

- **Unusual-activity flags.** What counts as unusual is undecided. Room is left: the `is:` key is reserved, and a flag would sit after the Change cell's content and under the detail panel's title. No scaffolding is built for it.
- **Saved views.** A shared or bookmarked URL reopens any view, which covers the need for now.

---

## Stage 1 — Structured event descriptor
**Mode:** Execute
**Status:** done — 552328f4
**Goal:** One pure function turns a stored event payload, its previous values and resolved names into the row model above, and a second turns that into search text.
**References:** `src/lib/realtime/protocol.md`, `src/lib/webhooks/formatters.md` (`describeMapEvent`, the wording to stay consistent with; it is not changed), `src/lib/map/connectionDeathSnapshot.md`
**Touches:** `src/lib/map/auditDescribe.ts` (+ `.md`), `src/types/index.ts` (+ `.md`), `tests/unit/audit-describe.test.ts` (+ `.md`)
**Done when:** unit tests cover every `MapEventKind` (an exhaustiveness check fails to compile when a kind is missing); position-only `system.updated` and `note.updated` yield no descriptor; the search text of each tested event contains every target, label, value and note the descriptor renders; the module imports neither `server-only` nor the DB client; `pnpm lint`, `pnpm typecheck` and the unit test pass.

## Stage 2 — Columns and write path
**Mode:** Execute
**Status:** done — cd1adac2
**Goal:** Every newly committed event that has a descriptor carries `subject_id`, `system_ids`, `changed` and `search_text`. Position-only updates have none and keep the column defaults.
**References:** `src/db/schema/ap/map_event.md`, `src/lib/map/mutations/core.md`, `src/lib/map/auditDescribe.md`
**Touches:** `src/db/schema/ap/map_event.ts` (+ `.md`), `src/db/migrations/0079_*.sql` (+ `.rollback.sql`), `docker/postgres/initdb/01-extensions.sql`, `src/lib/map/mutations/core.ts` (+ `.md`), `tests/integration/audit-columns.test.ts` (+ `.md`)
**Done when:** the migration adds the five columns, the extension and the four indexes, and applies and rolls back cleanly on the dev DB; an integration test commits a system, a connection, a signature and a note event and reads back the four columns, with system names resolved in `search_text`; the same test asserts the `pg_notify` payload for a commit is unchanged; the bulk signature paste still commits in one transaction; lint, typecheck and build pass.

## Stage 3 — Previous values at the mutation wrappers
**Mode:** Execute
**Status:** done — 1f0da1c9
**Goal:** Update events committed through the mutation wrappers record the previous value of each changed field in `audit.prev`.
**References:** `src/lib/map/mutations/core.md`, `systems.md`, `connections.md`, `signatures.md`, `notes.md`, `src/lib/map/auditDescribe.md` (`AuditPrev`, the shape of `audit.prev`)
**Touches:** `src/lib/map/mutations/core.ts`, `systems.ts`, `connections.ts`, `signatures.ts`, `notes.ts` (companions where an interface changes), `tests/integration/audit-prev.test.ts` (+ `.md`)
**Done when:** an integration test updates one field on each of the four subject types and finds the prior value under its canonical key in `audit.prev`; a note update that does not edit the title records no `prev.title`; the previous value is read inside the committing transaction; the descriptor renders it as `from`; `search_text` and `system_ids` of the event cover the previous values too (an old alias, the far end a signature was unlinked from); the broadcast payload is unchanged; lint, typecheck and build pass.

## Stage 4 — Previous values at job, topology and map-settings sites
**Mode:** Execute
**Status:** done — 68fa8990
**Goal:** The update events committed outside the wrappers record previous values the same way.
**References:** `src/lib/map/mutations/core.md` (`mutate`'s `audit` argument, where `prev` is recorded), `src/lib/jobs/tasks/autoEol.md`, `src/lib/jobs/locationCommit.md`, `src/lib/map/ensureTopology.md`, `src/app/(app)/actions/map.md`, `src/lib/map/auditDescribe.md` (`AuditPrev`)
**Touches:** `src/lib/jobs/tasks/autoEol.ts`, `src/lib/jobs/locationCommit.ts`, `src/lib/map/ensureTopology.ts`, `src/app/(app)/actions/map.ts` (`map.update`) (only the sites whose event changes a described field)
**Done when:** an integration test of the auto-EOL commit finds the prior EOL stage in `audit.prev`; a map rename and a settings toggle record `prev.name` and `prev.settings`; each of the four files either supplies `audit.prev` or is recorded in `## Notes` as emitting no described field; `pnpm dev` boots the job runner without a `server-only` crash; lint, typecheck and build pass.

## Stage 5 — Jump log in the death snapshot
**Mode:** Execute
**Status:** done — edf99b2f
**Goal:** A `connection.delete` event keeps the connection's jumps in `audit.jumps`.
**References:** `src/lib/map/mutations/core.md` (`mutate`'s `audit` argument), `src/lib/map/connectionDeathSnapshot.md`, `src/db/schema/ap/map_connection_log.md`, `docs/plans/wormhole-lifetime-instrumentation.md` (the three delete sites)
**Touches:** `src/types/index.ts` (+ `.md`; `AuditExtras` gains `jumps`), `src/lib/map/mutations/core.ts` (+ `.md`; it stores only `prev` so far), `src/lib/map/connectionDeathSnapshot.ts` (+ `.md`), `src/lib/map/mutations/connections.ts`, `src/lib/jobs/tasks/eolExpiry.ts`, `src/lib/jobs/tasks/expiredConnections.ts`, `tests/integration/audit-jumps.test.ts` (+ `.md`)
**Done when:** an integration test logs jumps on a connection, deletes it through each of the three sites, and finds the jumps in `audit.jumps` in the agreed shape, capped at 500; the `connection.delete` broadcast payload is unchanged; lint, typecheck and build pass.

## Stage 6 — Backfill
**Mode:** Execute
**Status:** done — d22a5c86
**Goal:** A re-runnable script fills the new columns for events written before Stages 2 and 3, including previous values folded from each subject's history.
**References:** `src/lib/map/auditDescribe.md`, `src/db/schema/ap/map_event.md`, `scripts/sde-bootstrap.md` (script conventions)
**Touches:** `src/lib/map/auditBackfill.ts` (+ `.md`), `src/lib/map/storedMapEvent.ts` (+ `.md`; the tolerant payload reader Stages 8 and 14 reuse), `src/lib/map/mutations/core.ts` (+ `.md`; exports the column mapping), `scripts/audit-backfill.ts` (+ `.md`), `package.json` (an `audit:backfill` script), `tests/integration/audit-backfill.test.ts` (+ `.md`)
**Done when:** an integration test seeds events with empty columns, including an update with no create before it and one payload the schema rejects, runs the backfill, and finds `subject_id`, `system_ids`, `changed` and `search_text` filled, `audit.prev` filled where the subject's earlier events determine it and absent where they do not, `prev.title` recorded only where a note's title really changed (the title rides every `note.updated`), and the rejected row given kind-only search text; a second run changes nothing and does not revisit position-only rows, which have no descriptor to fill them from; `payload`, `occurred_at` and `character_id` are never written; the script works in bounded batches and reports progress; lint and typecheck pass.

## Stage 6b — Jump logs survive every delete
**Mode:** Execute
**Status:** done — c69b60d3
**Goal:** A connection's jump log survives the connection's deletion whatever its type and however it is deleted.
**References:** `src/lib/map/mutations/systems.md` (`removeSystem`), `src/lib/map/mutations/connections.md`, `src/lib/map/connectionDeathSnapshot.md`, `src/lib/map/mutations/core.md`, the two Stage 5 notes below
**Touches:** `src/lib/map/mutations/systems.ts` (+ `.md`), `src/lib/map/mutations/connections.ts` (+ `.md`) if the delete step is shared, any other site that deletes an `ap_map_connection` row without its own event, `tests/integration/audit-jumps.test.ts` (+ `.md`)
**Done when:** an integration test logs jumps on a `wh` connection, retypes it to abyssal, removes one of its systems, and finds a `connection.delete` event for that connection carrying its death snapshot and its jumps in `audit.jumps`; the same holds for a jump folded onto a connection that was already abyssal; removing a system with several such links commits all of its events or none; undoing the removal still behaves as before; every site that deletes an `ap_map_connection` row either records the jumps or is listed in `## Notes` with the reason (a map purge takes the events with it); open clients end in the same state as before the change; lint, typecheck and build pass.

## Stage 7 — Query grammar
**Mode:** Execute
**Status:** done — c5a6f97e
**Goal:** One pure module parses a query string into typed filters, serializes it back, and encodes the whole view to and from URL parameters.
**References:** the Query grammar, Time and Page and URL sections above
**Touches:** `src/lib/map/auditQuery.ts` (+ `.md`), `src/types/index.ts` (+ `.md`), `tests/unit/audit-query.test.ts` (+ `.md`)
**Done when:** unit tests cover quoted values, exclusion, repeated keys, free text, unknown keys (including `is:`) reported as errors, parse then serialize round-trips, the absent-`q` default against an explicit empty `q`, presets against `from`/`to`, and rejection of malformed instants; lint, typecheck and the unit test pass.

## Stage 8 — Feed read layer and event routes
**Mode:** Execute
**Status:** done — 331b88a2
**Goal:** `GET events` and `GET events/[eventId]` serve structured rows for any query, range and sort direction.
**References:** `src/lib/map/audit.md` (the layer being superseded; reuse its account-main roll-up), `src/lib/map/storedMapEvent.md` (read payloads with `parseStoredMapEvent` and leave out drags with `isPositionOnlyEvent`, not with the schema and the exclusion in `audit.ts`), `src/lib/map/auditQuery.md`, `src/lib/map/auditDescribe.md`, `src/app/api/map/utils.md`, `src/lib/auth/blackout.md`
**Touches:** `src/lib/map/auditFeed.ts` (+ `.md`), `src/app/api/map/[mapId]/audit/events/route.ts` (+ `.md`), `src/app/api/map/[mapId]/audit/events/[eventId]/route.ts` (+ `.md`), `src/types/index.ts` (+ `.md`), `tests/integration/audit-feed.test.ts` (+ `.md`)
**Done when:** integration tests show that a system name finds the signature and connection events in that system, that a wormhole type, a changed value and a field label each find their rows, that `actor:` matches a main through its alt, that exclusions and repeated keys combine as specified, that both sort directions page without gaps or repeats, that `after` returns only newer rows, and that with actors hidden the rows carry no actor, `actor:` is ignored, free text does not match a pilot name and the event detail of a `connection.delete` returns its jumps without pilot ids; that a malformed instant or an unknown key gets a 400; a token event names the token's owner, resolved at read time, unless actors are hidden; an event stored in an older payload shape renders its descriptor, and one that cannot be read at all still appears, named by its kind; the existing dialog and its route still work; lint, typecheck and build pass.

## Stage 9 — Summary and suggestions
**Mode:** Execute
**Status:** done — ff5f3a74
**Goal:** `GET summary` and `GET suggest` serve the histogram, facet counts and typed-filter suggestions.
**References:** `src/lib/map/auditFeed.md` (`readAuditRequest` reads the view, `auditConditions` selects its events; count a facet by passing it the query without that facet's key), `src/lib/map/auditQuery.md`
**Touches:** `src/lib/map/auditSummary.ts` (+ `.md`), `src/app/api/map/[mapId]/audit/summary/route.ts` (+ `.md`), `src/app/api/map/[mapId]/audit/suggest/route.ts` (+ `.md`), `src/lib/map/auditFeed.ts` (+ `.md`; its kind classification is private so far), `tests/integration/audit-summary.test.ts` (+ `.md`)
**Done when:** integration tests show bucket counts summing to `total` and matching the feed for the same filters, each facet counted with its own key excluded, "All" bucketed from the map's first event, actor suggestions matching an alt's name to its main, and no actor suggestions while actors are hidden; a query is bounded for every route (repeated words count once, and one over a fixed size gets a 400), because each free-text word adds its own match and 300 short words over "All" took 17 s on 1.5 million events; a map viewer without `audit_view` gets a 403 from the audit routes; lint, typecheck and build pass.

## Stage 9b — Broad system filters stay fast
**Mode:** Execute
**Status:** done — 90c9865a
**Goal:** Every query the limits allow answers in about the time of an unfiltered one, whatever number of systems its `system:` filters match.
**References:** `src/lib/map/auditFeed.md`, `src/lib/map/auditSummary.md`, `src/lib/map/auditQuery.md`, the Stage 9 notes
**Touches:** `src/lib/map/auditFeed.ts` (+ `.md`), `src/lib/map/auditSummary.ts` (+ `.md`), `src/lib/map/auditQuery.ts` (+ `.md`; the instant bound), the existing audit test files for these modules
**Done when:** on a synthetic map with about 2 million events and 2,000 `J1…` systems, `GET summary` and `GET events` over "All" for `system:j1`, `-system:j1` and the largest number of such filters the limits allow each take about two seconds or less (16 s and 14 s before this stage; an `exists (… unnest(system_ids) …)` rewrite was tried and does not help), with the figures recorded in `## Notes`; results are unchanged, shown by the existing suites plus a test that compares a broad `system:` filter and its exclusion with a plain evaluation; an instant past the year 9999 in UTC gets a 400, not an unhandled error; an account found through an alt's full name is not ranked below partial matches in the actor suggestions; lint, typecheck and build pass.

## Stage 10 — Audit page, table and detail panel
**Mode:** Execute
**Status:** done — 5df94b87
**Goal:** `/map/<id>/audit` renders the feed for the view in its URL as a structured, burst-grouped table with a detail panel.
**References:** `docs/plans/audit-console/Main.dc.html` (table, result line, detail panel), `src/app/(app)/map/[[...slug]]/page.md`, `src/lib/auth/rights.md`, `src/lib/map/auditQuery.md`, `src/lib/map/auditDescribe.md`, `src/lib/map/auditSummary.md` (the result line's total and removals; it has no split of removals by pilots, and `pilots` ignores `actor:` filters, so leave it out while one is set)
**Touches:** the page file for the route (+ `.md`), `src/components/audit/AuditConsole.tsx`, `AuditTable.tsx`, `AuditDetailPanel.tsx` (+ companions), `tests/unit/audit-bursts.test.ts` (+ `.md`)
**Done when:** the route builds and resolves beside the map's optional catch-all route; a viewer without `audit_view` gets the not-found state; a unit test covers burst grouping (same actor, kind and first system, each within 2 s of the last, three or more) across a page boundary and in both sort directions; rows load on scroll in both sort directions and do not wait for `GET summary`; the EVE/Local switch, sort, "Group bursts" and the open event round-trip through the URL; clicking an actor, system or signature chip adds that filter to `q`; long values (intel, note bodies) are clamped in the table and whole in the detail panel; lint, typecheck and build pass.

## Stage 11 — Query bar and facets
**Mode:** Execute
**Status:** done — bf127c4a
**Goal:** The query bar and facet row edit the query, with suggestions and counts.
**References:** `docs/plans/audit-console/Main.dc.html` (query bar, facet row), `Controls.dc.html` (suggestions panel), `src/lib/map/auditQuery.md`, `src/lib/map/auditSummary.md`, `src/components/audit/AuditConsole.md`, `useAuditData.md`
**Touches:** `src/components/audit/AuditQueryBar.tsx`, `AuditFacets.tsx` (+ companions), `src/components/audit/AuditConsole.tsx` (+ `.md`; it shows the errors of an unreadable view in place of the log so far), `src/components/audit/useAuditData.ts` (+ `.md`; it passes on only the message of a 400, not its `errors`)
**Done when:** typed filters become removable chips and round-trip through the URL; exclusions render distinctly; an unknown key shows its error under the bar and sends no request; the errors of a 400, which is how a query that is too large is reported, show in the same place; Type and Action facets and "Hide automation" toggle their filters and show counts from `GET summary`; suggestions appear for `actor:`, `system:` and `sig:`; while actors are hidden the bar says actor filters are unavailable; lint, typecheck and build pass.

## Stage 12 — Time controls
**Mode:** Execute
**Status:** done — 417412f4
**Goal:** Presets, the histogram, the custom range picker and "around a moment" set the range.
**References:** `docs/plans/audit-console/Main.dc.html` (time card), `Controls.dc.html` (range picker), `src/lib/map/auditQuery.md`, `src/lib/map/auditSummary.md`, `src/components/audit/AuditConsole.md`
**Touches:** `src/components/audit/AuditTimeControls.tsx`, `AuditHistogram.tsx`, `AuditRangePicker.tsx` (+ companions), `src/components/audit/AuditConsole.tsx` (+ `.md`), `src/components/audit/AuditDetailPanel.tsx` (+ `.md`), `src/lib/map/auditTime.ts` (+ `.md`; it only renders instants so far), `src/lib/map/auditQuery.ts` (+ `.md`) and `src/types/index.ts` (+ `.md`) for the range a zoom started from, `tests/integration/audit-summary.test.ts` (+ `.md`)
**Done when:** the nine presets and a custom range round-trip through the URL; the picker reads and shows times in the selected zone, to the second; clicking a histogram bar zooms to exactly the events that bar counts (from its `start` to 1 ms before the next, cut off at the range's `to`, or the response's `now` for a preset, because the last bar can reach past it), and "Reset zoom" restores the preset; "Show ±5 min around this" in the detail panel clears the filters and sets the range; a unit test covers zone conversion for a custom range across a DST change; lint, typecheck and build pass.

## Stage 13 — Live tail and retiring the dialog
**Mode:** Execute
**Status:** done — 3985bb50
**Goal:** The page follows new events when asked, and it is the only audit surface.
**References:** `src/lib/realtime/useRealtime.md`, `src/components/map/MapCanvas.md`, `src/components/audit/AuditConsole.md`, `useAuditData.md`, `auditFeedState.md`, `AuditTimeControls.md`, the Live and Blackout sections above
**Touches:** `src/components/audit/AuditConsole.tsx` (+ `.md`), `src/components/audit/useAuditData.ts` (+ `.md`), `src/components/audit/auditFeedState.ts` (+ `.md`), `src/components/audit/AuditDetailPanel.tsx` (+ `.md`), `src/components/audit/AuditTimeControls.tsx` (+ `.md`), `src/lib/map/auditDescribe.ts` (+ `.md`), `tests/unit/audit-console.test.tsx` and `audit-feed-state.test.ts` (+ `.md`), `src/components/map/MapCanvas.tsx` (+ `.md`), `src/components/dialogs/MapSettingsDialog.tsx` (+ `.md`) where it mentions the dialog, `src/types/index.ts` (+ `.md`; it re-exports the old feed's types), the four integration tests that read the old feed or its route (`add-character-rehome`, `blackout-attribution`, `title-delegation`, `user-api-map-actions`), moved to the new ones; deletes `src/components/map/manage/MapAuditDialog.tsx`, `MapAuditBrowser.tsx`, `src/lib/map/audit.ts`, `src/app/api/map/[mapId]/audit/route.ts`, their companions, and `tests/unit/audit-actor-summary.test.ts` (+ `.md`)
**Done when:** with Live on and a range ending now, a `mapUpdate` for the map triggers one `after` fetch and matching rows join the list, each once, and no loaded row still inside the window is dropped for it; on a preset the window rolls as the Live section says, on an idle map too, with the list, the counts, the histogram and the shown ends of the range over the same window, and with Live off none of them moves; an open event that leaves the window keeps its detail panel; choosing the preset that is already selected reads it again from now; a page left on Live holds no more than `MAX_LOADED_ROWS` events, counting those that wait, by letting the oldest go, and scrolling can load them again where the sort puts them last, no event that the limit cuts off leaves the counter unseen, and a catch-up larger than the limit does not pass for the whole view; an event that commits after a newer one was already shown still appears; when the list is scrolled away from the newest end the new rows wait behind a counter; Live is unavailable for a range that ends in the past, and stops when the end of one that lies ahead passes; no timer requests rows; the toolbar "Audit log" control is a link to the page that opens a new tab; nothing imports the deleted modules; when any response shows that Blackout started or lifted since the view was read, the whole view is read again, whatever order the responses arrive in and without requests that repeat forever, so rows, counts, filters, the open details and the notice never mix the two states; lint, typecheck and build pass.

## Stage 14 — Trace read layer
**Mode:** Execute
**Status:** done — 99e522b4
**Goal:** `GET trace` returns one entity's lifespan: events, summary, connection state lanes, jumps and people.
**References:** the Lifespan trace section above, `src/lib/map/auditFeed.md`, `src/lib/map/storedMapEvent.md` (its placeholders are not facts: a lane must not start from a field the stored create lacks), `src/lib/map/connectionMassLog.md`, `src/lib/map/connectionDeathSnapshot.md`
**Touches:** `src/lib/map/auditTrace.ts` (+ `.md`), `src/lib/map/auditFeed.ts` (+ `.md`; the step from stored events to rows is private so far), `src/app/api/map/[mapId]/audit/trace/route.ts` (+ `.md`), `src/types/index.ts` (+ `.md`), `tests/integration/audit-trace.test.ts` (+ `.md`), `tests/integration/audit-feed.test.ts` (+ `.md`; it expects the event detail to keep jumps without pilots), `src/components/audit/AuditDetailPanel.tsx` (+ `.md`) where it has to say so, `tests/unit/audit-console.test.tsx` (+ `.md`) for that
**Done when:** integration tests trace a connection from create through updates to delete and find its events oldest first, its linked signature's events marked as such, mass, EOL and rolling lanes whose segments tile the life without gaps, jumps from the live log before the delete and from `audit.jumps` after it, a collapsed connection with an empty jump list told apart from one with none stored, and per-person change and jump counts; a connection whose row is gone without a `connection.delete` event (an abyssal link deleted with its system before Stage 6b) is not reported alive; a system trace spans two visibility stints; a subject on another map is not found; a connection that is `lost` still lists its linked signature's events after its own last one; with actors hidden there are no people, and neither the trace nor the event detail of a `connection.delete` gives any jump or anything counted from them, but both say that jumps are hidden; lint, typecheck and build pass.

## Stage 15 — Trace page
**Mode:** Execute
**Status:** done — 67bec12d
**Goal:** `/map/<id>/audit/trace/<type>/<subjectId>` renders the lifespan view.
**References:** `docs/plans/audit-console/Trace.dc.html`, `src/lib/map/auditTrace.md`, `src/app/api/map/[mapId]/audit/trace/route.md`, `src/lib/map/auditDescribe.md` (its labels for a cause of death and an EOL stage are private so far; the trace carries raw values), `src/components/audit/AuditConsole.md`, `useAuditData.md` (`useAuditReading` reads a page again when Blackout changes; the detail panel needs its `ask`), `src/app/(app)/map/[mapId]/audit/page.md` (the gate to repeat), `src/components/map/MapEmptyState.md`
**Touches:** the page file for the route (+ `.md`), `src/components/audit/AuditTrace.tsx`, `AuditTraceLanes.tsx`, `AuditTraceTimeline.tsx` (+ companions), `src/components/audit/AuditDetailPanel.tsx` (+ `.md`), `src/lib/map/auditDescribe.ts` (+ `.md`; export the labels), `src/lib/map/auditTrace.ts` (+ `.md`), `src/types/index.ts` (+ `.md`), `tests/integration/audit-trace.test.ts` (+ `.md`)
**Done when:** the route builds and is gated like the log; the detail panel's "Trace lifespan" links to the trace of the event's subject and is absent for map and access events; the include toggles refetch and round-trip through the URL; quiet gaps collapse with their duration; "Open these events in the log" returns to the log with the range of the life and the closest query there is, automation included (no filter selects one entity: two `system:` filters mean either system, and only a signature has its own key); a collapsed connection with no stored jumps says so, one whose jumps Blackout hides says that instead, without jump markers, count or mass, and a full jump list reads as a minimum; a `lost` subject reads as gone at an unknown time, a dormant connection, which can be a stargate or jump-bridge link as well as a wormhole, as hidden rather than collapsed, a lane segment without a value as unknown, and a capped `nearby` list says that older events are left out; an automated test covers the page gate of both audit routes (a map viewer without `audit_view` gets the not-found state); lint, typecheck and build pass.

## Stage 16 — Export and links
**Mode:** Execute
**Status:** done — 3a59f639
**Goal:** The current view exports as CSV or JSON, and a view or a single event can be copied as a link.
**References:** `docs/plans/audit-console/Controls.dc.html` (export card), `src/lib/map/auditFeed.md` (`queryAuditLog` does not cap `limit`), `src/components/audit/useAuditData.md` (`window`), `src/lib/map/auditTraceView.md` (`auditLogHref`; its `auditEventHref` drops the filters, which a link to an event in the current view must not)
**Touches:** `src/app/api/map/[mapId]/audit/export/route.ts` (+ `.md`), `src/components/audit/AuditExportMenu.tsx` (+ `.md`), `src/components/audit/AuditConsole.tsx` (+ `.md`), `tests/integration/audit-export.test.ts` (+ `.md`)
**Done when:** an integration test exports a filtered range in both formats, finds the same events the feed returns in the same order, a hard stop at 10,000, CSV cells that begin with a formula character neutralised, and no actor columns while actors are hidden; the menu states how many events will export, and the export covers the window the page shows, not the preset counted back from the click; "Copy link to this view" and "Copy link to this event" produce URLs that reopen the same state; lint, typecheck and build pass.

## Stage 17 — Row menu and keyboard
**Mode:** Execute
**Status:** done — 735d6cca
**Goal:** Each row offers its pivots from a menu and from the keyboard.
**References:** `docs/plans/audit-console/Controls.dc.html` (row menu, key hints), `src/components/audit/AuditTable.md`, `AuditDetailPanel.md`, `AuditQueryBar.md`, `src/lib/map/auditTraceView.md` (`auditTraceHref` gives the address of a trace, or null where there is none)
**Touches:** `src/components/audit/AuditRowMenu.tsx` (+ `.md`), `src/components/audit/AuditQueryBar.tsx` (+ `.md`; its text field is private so far, and `/` has to focus it), `src/components/audit/AuditDetailPanel.tsx` (+ `.md`; its "Only" and "Exclude this actor" edits are private so far; its "Copy link to this event" goes through `onCopyLink`, which the row menu can share: `copyLink({ event })` in `AuditConsole.tsx` links to any event in the current view), `src/components/audit/AuditTable.tsx` (+ `.md`), `src/components/audit/AuditConsole.tsx` (+ `.md`)
**Done when:** with Live on, which can take the open event out of the list, `J` and `K` still move to a row; the menu offers trace, around this, only and exclude this actor, only this system, copy link and copy row as text, omitting what does not apply to the row or is hidden by Blackout; `/` focuses the query bar, `J` and `K` move the selection, `Enter` opens details, `Esc` closes them, and the menu's own keys act on the selected row; no shortcut fires while a text input has focus or the time picker or the export menu is open, whose own `Esc` leaves the details open; lint, typecheck and build pass.

## Stage 18 — History links from the map
**Mode:** Execute
**Status:** done — ff0f9e14
**Goal:** A system or connection on the map opens its lifespan in the audit page.
**References:** `src/components/map/MapContextMenu.md`, `src/components/map/MapCanvas.md`, `src/lib/map/auditTraceView.md` (`auditTraceHref`)
**Touches:** `src/components/map/MapContextMenu.tsx` (+ `.md`), `src/components/map/MapCanvas.tsx` (+ `.md`)
**Done when:** the system and connection context menus show "History" only to holders of `audit_view`; it opens the subject's trace in a new tab; lint, typecheck and build pass.

---

## Manual verification
_(worked by the user once, after the run; the plan is not complete until it passes)_
- **Stage 2:** on the deployed dev instance and then on prod, the migration applies without a superuser (`pg_trgm` is a trusted extension) and map edits are not blocked for a noticeable time while it runs.
- **Stage 6:** run `audit:backfill` on the deployed dev instance, then on prod. It finishes, any "Unreadable payloads" it lists are few, a second run reports nothing to do, and map edits stay responsive throughout.
- **Stage 8:** on the prod-size map after the backfill, a signature ID from months ago with range "All" returns in well under a second, and a system name finds the signature and connection events in that system.
- **Stage 9:** on the prod-size map, the histogram and facet counts for "All" arrive within about two seconds and never hold up the rows.
- **Stage 9b:** on the prod-size map over "All", the summary for `system:j` and for `-system:j` arrives about as fast as with no filter.
- **Stage 10:** the table reads like `Main.dc.html`; a signature paste shows as one expandable row; no markdown markers appear anywhere.
- **Stage 11:** on the prod-size map with `range=all`, `sig:` and two letters in the query bar bring up suggestions within about a second.
- **Stage 12:** the time card reads like `Main.dc.html`, and the "Custom" popover holds the range and "Around a moment" forms of `Controls.dc.html`.
- **Stage 12:** set a custom range in Local, switch to EVE, and confirm the same instants are shown in both.
- **Stage 13:** with Live on in one tab, edit the map in another and watch the row arrive; scroll down, edit again, and see the counter instead.
- **Stage 13:** the same sorted oldest first: at the end of the list a new row appears and the list scrolls along. The automated tests stub scrolling, so neither order has been checked in a browser.
- **Stage 13:** with Live on and 15m selected, watch an event leave the list after 15 minutes without anything new happening; scroll down and see that nothing leaves until you return to the newest end; turn Live off and see everything stand still.
- **Stage 14:** on the prod-size map after the backfill, `GET trace` for the Home system with `nearby=on`, and for a connection of Home that lived a day or more, each answer within about two seconds.
- **Stage 15:** the trace page reads like `Trace.dc.html`, and its lanes, markers and time labels line up, also for a life of several weeks. The automated tests lay nothing out.
- **Stage 15:** trace a connection that was rolled after Stage 5 shipped and confirm the lanes, the jumps and "Who touched it" tell the same story as the in-game events.
- **Stage 13 and 15:** under Blackout as a restricted viewer, no pilot name appears in the log, the detail panel, the trace or an export, and no jump appears in the trace or the detail panel.
- **Stage 16:** export a view as CSV and as JSON from the browser. Both save as files while the page stays, and the CSV opens in the spreadsheet you use with its columns apart and `→` and accented names intact. "Copy link to this view" and "Copy link to this event", pasted into a new tab, open the same view.
- **Stage 16:** name a note `;=1+1`, export a view that lists it as CSV, and open the file with a double click in an Excel that uses `;` as list separator (Polish or German settings). The text shows as `'=1+1` and no cell shows `2`.
- **Stage 17:** open a row's menu from its button and by right click, near the bottom and right edges too: it reads like the row menu of `Controls.dc.html` and stays on the screen. Hold `J` past the bottom of the screen: the list scrolls along, loads more, and the selected row is easy to tell from the one whose details are open.
- **Stage 17:** with details open, open the time picker, then the Export menu, and press `Esc` in each: the popup closes and the details stay; a second `Esc` closes them. The automated tests cannot reproduce the order in which a browser updates the page between two listeners.
- **Stage 18:** right-click a system and a connection on the map and open History for each. The lifespan of that entity opens in a new tab, and in the map tab the menu is closed.

## Notes
_(appended by executing sessions; non-obvious findings only)_
- `character_id` is `ON DELETE SET NULL`, so an erased pilot's events have no character, like automated ones. `actor_erased` (migration 0080) tells them apart: a trigger sets it when the foreign key clears the id, which needs no backfill. Events whose pilot was erased before that migration still read as automation.
- `search_text` is rendered when the event is written. Relabelling a field later leaves older rows searchable by the old label until `audit:backfill` is re-run over them.
- Modules reachable from `commitMapEvent` run in the job runner under bare tsx and must not import `server-only`. Lint, typecheck and build do not catch it; `pnpm dev` does.
- Integration tests run against the local dev DB, which is disposable. Tests should still clean up the rows they create, so later runs are not disturbed.
- The backfill updates rows of an append-only table once, by design. Only an `AFTER INSERT` trigger exists on `ap_map_event`, so it broadcasts nothing.
- `describeAuditEvent` returns null for a position-only update, so those rows keep empty audit columns for good. `search_text IS NULL` therefore does not by itself mean "not backfilled yet".
- `names.tokenOwner` is for read time only. Passing it when building `search_text` would store a pilot name that free text could match under Blackout.
- `audit.prev` holds raw values (`AuditPrev`), not display text: `leads_to` is an `ap_map_system` id, `type` a wormhole code, `bubble` and `settings` small objects. A key that is present but null means "was empty", so a site must leave out what it does not know.
- A manual change of a signature's ID records only the new ID: every `signature.update` carries `sigId`, and there is no canonical key for it.
- Stage 1: the map settings forms resubmit every field, so a key in a `map.update` payload does not mean that field changed. The descriptor drops the ones equal to `prev`, which works only if `prev.name` and `prev.settings` cover every submitted key, unchanged ones included: a key left out reads as an unknown previous value and is listed as a change.
- Stage 1 review, for Stage 6: in the dev DB most older create events fail today's `mapEventPayloadSchema` (282 of 326 `system.added`, 255 of 278 `connection.create`, 156 of 195 `signature.create`, also 304 of 479 `signature.update`; newest failure 2026-08-03), because of fields added later (`staticTypeIds`, `sourceBubbled`) and old enum or null shapes. Rejected rows are the bulk of old history, not a rare case: kind-only search text for them would leave old signature IDs unfindable, against the Stage 8 manual check. Prod was not measured.
- Stage 2: the four index builds of migration 0079 still scan every existing row, under the table lock the column adds took. On a synthetic 2M-row, 1 GB unpartitioned table in cache they took about 2 s in total; a partitioned table of the same size read from disk took about 15 s. Reads wait on that lock as well as writes, so apply it on prod at a quiet hour, after a `VACUUM ap_map_event`: on a never-vacuumed table the first build ran for minutes. Prod was not measured.
- Stage 2: two DB suites fail on this dev machine for reasons outside the plan. `thera-sync` cannot clean up because leftover `AutoTag ...` maps (2026-11-23) hold systems in its constellation. `location-poll-zombies` times out in its backlog test; the likely cause is a running `pnpm dev`, whose worker takes the due job the test enqueues.
- Stage 2, for Stage 6: the step that turns a descriptor into column values is private to `src/lib/map/mutations/core.ts`. The backfill needs the same mapping, so export and reuse it rather than copying it.
- Stage 3, for Stage 6: a complete update row can still have a null `audit`, so a missing `audit.prev` does not by itself mean "not backfilled yet". Edits of only a signature's ID, class kind or activity override have no canonical key, and a previous signature type with no wormhole code is left out as unknown.
- Stage 3: a site that reads previous values with a plain `SELECT` before its `UPDATE` records a stale one when two edits race (six parallel tag edits all recorded the same value). The wrappers read with `FOR NO KEY UPDATE`, the lock the update takes anyway; `FOR UPDATE` would also block inserts that reference the row.
- Stage 3 review: some existing suites wipe whole tables. `jobs/sov-fw-refresh` empties `universe_sovereignty_map` and `universe_faction_war_system`; `jobs/housekeeping`, `jobs/instrumentation` and `webhook-dispatch` clear all of `ap_job_run`. That is acceptable on the local dev DB, which is disposable. A throwaway container still gives cleaner results for job suites, because a running `pnpm dev` worker takes their jobs. `tracking-toggle` and `tracking-seed` also fail on the dev DB without this plan's changes.
- Stage 4: a `map.update` with no changes to list is normal. A save of only the tagging settings carries just the map id (`audit` null), and a resubmit of unchanged values lists nothing (`audit.prev` set, `changed` empty). Both have a descriptor, so the feed must render a row with an empty change list.
- Stage 4: `locationCommit.ts` and `ensureTopology.ts` also emit `system.added` and `connection.create`, which describe no changed field and record no `audit.prev`. For Stages 6 and 14: one connection can have several `connection.create` events, because traversing a dormant hole re-broadcasts it with its full current state, and `restoreConnection.ts` re-broadcasts one too. Only the first is its birth.
- Stage 4: a second `pnpm dev` in this directory refuses to start while one is running. To check the job runner for a `server-only` crash, run `pnpm build`, then `pnpm start` with `NODE_ENV=production` (without it `server.ts` starts a dev server), another `PORT` and a throwaway `DATABASE_URL`: it boots the same `server.ts` under bare tsx.
- Stage 5: `audit.jumps` stores the raw character id, so a pilot erased after the collapse keeps an id there that resolves to no `ap_character` row. Readers must look the name up and treat a miss like a null `c`, not drop the jump. The ship type `s` has no foreign key there either and can also fail to resolve. A list of exactly 500 may be truncated, which makes a jump count or total mass a minimum.
- Stage 5, for Stage 14: in events written before Stage 6b, a connection can vanish without a `connection.delete` event. `removeSystem` deleted the abyssal links of a removed system under the one `system.removed` event, so such a link has no death snapshot and no `audit.jumps`. It can have had logged jumps (a `wh` connection retyped to abyssal, or a wormhole jump folded onto an abyssal one), and those are lost, so report its jumps as unknown, not as none. Since Stage 6b each such link has its own `connection.delete`.
- Stage 5 review: the text of a failed query lists its parameters, which for a `connection.delete` include the pilot ids of `audit.jumps`. `mutationError` in `mutations/core.ts` keeps it from the client and the log; use it in any new `catch` around a transaction that deletes connections.
- Stage 6: with missing fields tolerated, every one of the 3,176 events copied from the dev DB can be read; no old enum values turned up. Prod was not measured, so read the "Unreadable payloads" list the script prints there.
- Stage 6: until 2026-06-12 every `system.updated` sent through the systems PATCH route without a rally, drags included, carried `rallyAt: null` whatever the system's rally was (464 of 703 dev drags); the rally itself was not cleared. `parseStoredMapEvent` and `isPositionOnlyEvent` treat that null as no edit, and it must not be read as the rally's state either; the exclusion in `audit.ts` does not know about it.
- Stage 6: also until 2026-06-12, connection updates and deletes did not name their end systems, nor signature updates and deletes their system and signature ID. Those rows read "unknown system" or "unknown signature", have empty `system_ids` and are not found by name, only through `subject_id`. The backfill does not fill them in from the create event, because the feed renders from the payload and search would then match text the row does not show.
- Stage 6: the backfill always walks every event instead of selecting rows with a null `search_text`, because previous values need the whole history anyway. Partial runs over a synthetic 950k-row copy in a local container filled roughly 2,000 events per second (about 500 with autovacuum competing), and a rerun passed the finished part many times faster. Two million rows may therefore take from a quarter of an hour to over an hour.
- Stage 6: the backfill classes a `note.updated` that carries a position and a new title as a drag. No UI sends that pair, and an event written since Stage 3 is recognised by its recorded `prev.title`.
- Stage 6 review: connection updates from before 2026-06-03 state only `isEol` or `isFrigate`, which the reader drops, so those rows list no change and `field:eol` does not find them (14 rows in dev). Nothing false is stored.
- Stage 6b: every site that deletes an `ap_map_connection` row now records its jumps, except a map purge (the `map-purge` cron and `adminPurgeMap`), which deletes the map's events with it, and the demo seed scripts, which delete whole demo maps. Nothing deletes `ap_map_system` rows outside a map delete, so that cascade loses no jumps.
- Stage 6b, for Stages 8 and 13: a system removal commits its `connection.delete` events before its `system.removed`, but the `system.removed` has the smallest event id of the group, because its id is allocated first. Page and tail on `(occurred_at, id)`, never on `id` alone.
- Stage 6b: the abyssal links are read with `FOR UPDATE` because group delete removes systems in parallel requests. Without it, removing both ends of one link fails one of the two removals with "Connection not found on map."
- Stage 7, for Stages 10 and 11: `parseAuditQuery` leaves a broken part out of `query`, so adding or removing a filter by parse, edit and serialize deletes what the user was still typing. Edit filters that way only when there are no errors, or keep the unfinished text out of the string being edited.
- Stage 7 review, for Stage 8: an all-digit `event` id can overflow `bigint`, and a NUL character in `q` passes the parser but Postgres text refuses it; neither may end as a 500. View instants are cut to milliseconds, so if `to` is inclusive an event later within that millisecond is missed: decide the bound and document it.
- Stage 7 review, for Stages 10 and 11: build `field:` chips from `change.key`, not `change.label`, since some labels shown in a row (a single map toggle, `bubble at <system>`) are not canonical. Skip empty values when building a filter: `actor:` with no value is a parse error. `-"two words"` is read as literal text, not as an exclusion.
- Stage 8, for Stage 13: an event's time is taken just before its transaction commits, so a slower one can appear with an earlier time than one already shown, and a strict `after` the newest row misses it for good. Start `after` some seconds before the newest row and drop the ids already in the list.
- Stage 8: on a synthetic map with 1.5 million events, first pages over "All" took under 40 ms for most searches that found something (about 190 ms for `type:map` with three matches). A type, action or field that occurs nowhere on the map took 0.1 to 1.4 s, because the whole history is read. Prod was not measured.
- Stage 9: on a synthetic map with 2 million events in a local container, `GET summary` over "All" took 0.9 to 1.5 s, 30 days about 0.2 s and 24 hours under 0.1 s. On one with 1.5 million events, 2,000 systems all named `J1…` and 26,000 signature IDs, suggestions over "All" took 0.2 to 0.3 s for `system:` with nothing, `j` or `j1` typed, and 0.5 to 0.7 s for `sig:` while the text still matches most IDs, so debounce them in Stage 11. Prod was not measured.
- Stage 9: a freshly migrated throwaway database has no `ap_instance` row, and `blackout-attribution` fails there because it only updates that row. Insert one with `id = 1` first.
- Stage 9: run in parallel on a throwaway container, `audit-feed` can time out in `beforeAll` (36 tests skipped). Commits took 300 to 750 ms there and the hook makes dozens in a row; nothing waits on a lock. `alter system set fsync = off` plus `select pg_reload_conf()` in that container fixes it and makes the suites about three times faster.
- Stage 9b: on a synthetic map with 2 million events and 2,000 systems all named `J1…` in a local container, over "All":

  | Query | `GET summary` before | after | `GET events` before | after |
  |---|---|---|---|---|
  | no filter | 1.0 s | 1.0 s | 0.02 s | 0.02 s |
  | `system:j1` | 13.1 s | 1.4 s | 0.02 s | 0.03 s |
  | `-system:j1` | 5.0 s | 0.3 s | 0.02 s | 0.3 s |
  | 20 × `system:` | 16.9 s | 1.4 s | 0.05 s | 0.05 s |
  | 20 × `-system:` | 6.5 s | 0.3 s | 0.1 s | 0.3 s |
  | 10 × `system:` with 10 × `-system:`, no match | 6.0 s | 0.3 s | 14.8 s | 0.3 s |

  Prod was not measured.
- Stage 9b: the lookup is fast only while Postgres sees the id list as a constant when it plans. `node-postgres` plans unnamed statements with their values, so it does; a named prepared statement with a generic plan would compare the list one by one again.
- Stage 9b: 20 free-text words that each match most events still take `GET summary` over "All" about 3 s on that map, and 20 `-sig:` filters 1.5 to 2.6 s. No number of systems is involved, and this stage did not change it.
- Stage 9b review: with several `system:` filters Postgres underestimates the matching rows and sorts the whole map instead of walking the time index, so a feed page over "All" can take 0.5 to 0.7 s where it took 10 to 25 ms before. The cost recurs on every page while scrolling.
- Stage 10: the page holds at most 2,000 events (`MAX_LOADED_ROWS`) and then asks for a narrower view, because a view over "All" can have millions. On a busy map that can be less than a day, so reaching older events depends on the range controls of Stage 12.
- Stage 10: the view changes through `window.history.pushState` and `replaceState`, which Next.js follows in `useSearchParams` without a server render. `router.push` would render the page on the server on every row click.
- Stage 10: removals in the result line are summed from the summary's buckets. `facets.action.removed` ignores the view's own `action:` filters, so it is wrong there.
- Stage 10, for Stage 13: the counts are read once per view, so rows that arrive live do not change them. Decide whether Live refreshes them, and not once per event, since a summary over "All" takes a second or more.
- Stage 10: to see the page without EVE SSO, run `next start` (no job runner, so nothing calls ESI) on a throwaway database with its own `AUTH_SECRET`, behind a small local proxy that adds a session cookie made with `encode` from `next-auth/jwt`.
- Stage 10 review, for Stage 11 or 13 if touched: two very fast clicks on sort or "Group bursts" count as one, because the new value comes from the last render; failed counts and a failed detail panel offer no retry; "1 loaded in 1 rows".
- Stage 11, for Stage 12: every change goes through `updateView`, which reads the URL with defaults for what it cannot read. On a URL with a broken `from` or `to`, editing a filter therefore also resets the range to the last 24 hours, without saying so.
- Stage 11 review, for Stage 13: when Blackout starts while a page is open, the suggest route answers `actor:` with an empty list and no flag, so the panel says "None in this time range" until the next events answer. Nothing leaks, but the sentence is untrue; an `actorsHidden` flag on the suggest answer would fix it. In `AuditQueryBar.tsx`, Escape and blur keep the highlighted suggestion, so it is highlighted again when the panel reopens.
- Stage 12: the picker leaves out the preset list of `Controls.dc.html`, because the same nine buttons sit beside it. "Custom range" and "Around a moment" are two forms with a button each, so it is never in doubt which one is applied.
- Stage 12, for Stage 13: the time card shows the end of a preset as the `now` of the last summary, and its last bar zooms to that instant. Rows that arrive live are later than both until the counts are read again.
- Stage 12, for Stages 13 and 15: anything that depends on the browser's zone must stay out of the server render, or hydration fails for `tz=local`. Rows escape this only because they load in the browser.
- Stage 12, for Stage 13: a range with a fixed end can end ahead of now: one typed so, or the minutes around a recent event.
- Stage 12: `vi.stubEnv('TZ', …)` changes the zone of `Date` in the unit tests, on Windows too.
- Stage 12: a pasted time followed by a word spelled like a zone abbreviation (`20:06 west hole`) is refused on purpose. Reading abbreviations in upper case only was rejected: a zone typed in lower case would then silently give another time.
- Stage 13: the kinds in `AUDIT_ONLY_EVENT_KINDS` (API tokens created, revoked and suspended) are never broadcast, so a page on Live shows them only with the next change that is.
- Stage 13: Live subscribes to the map like an open map tab does, so the account counts as viewing it, and a first-ever subscription turns on tracking for its characters. For that reason the page subscribes only while Live is on. An event that commits in the instant between the first catch-up request and the server accepting the subscription shows up with the next change.
- Stage 13: a preset counts back from now on every request, so pages, a new sort and later counts are asked for with both ends of the window the list shows, not with the preset. Only the first list and its counts carry the preset. They are asked for together but each is read at its own instant, milliseconds apart, so an event that commits right between the two is counted without being listed.
- Stage 13: a page and a fetch for new events must not run at once. An event that commits between the two, with a time on that page, is in neither answer: the page was read too early, and the fetch leaves it to the page.
- Stage 13: an observer reports only after the first paint. Until it has, the list counts as scrolled away, or turning Live on further down would drop the rows being read.
- Stage 13: a live page that grows past 2,000 events is cut to 1,500, not to 2,000, because a full list may not load more on scroll. At most 1,000 of those wait behind the counter, so that the rows being read do not all go; the rest stay counted and load by scrolling after the counter is clicked.
- Stage 13: counts are read again 30 seconds after live events join the list, once however many there were. On an idle map they follow the window only once a histogram bar has passed, 24 minutes on the 24 hour preset. Until then the result line, the histogram and the shown ends are behind the list.
- Stage 13: the unit tests' fake server must give the same `actorsHidden` on every route at any one time. One that always disagrees makes the page read the view again forever, which the real routes cannot do: each reads the same database row.
- Stage 13: following Blackout by mending the loaded state (stripping names, rereading only lists chosen by pilot) was rejected after three reviews each found another order of answers it got wrong.
- Stage 13: the `Done when` only followed a view that stays open. What is kept from one that was left is the other half: state found again under the same view key carried an old live position and old counts into the new reading. The list therefore starts over on every change of view, and its counts go by `windowId`, not by the view.
- Stage 13: the token phrases and `tokenOwnerName` in `src/lib/webhooks/formatters.ts` are now reached only by unit tests: the old log was their one caller, and the dispatcher never posts token events. Left in place.
- Stage 13: after deleting a route, `pnpm typecheck` and `pnpm build` fail on the stale `.next/dev/types/validator.ts` of an earlier `pnpm dev`. Delete `.next/dev/types`.
- Stage 13 review, not planned in any stage: with Live on while the socket is down, the window and the counts keep rolling though no rows can arrive, so the counts can exceed the list until it reconnects; the app's "Live updates are unavailable" banner shows meanwhile. A browser without `SharedWorker` would stay that way. Holding the window while the connection is not open would fix both.
- Stage 14: `summary.status` has a third value, `lost`, for a subject whose row is gone with no event to say when. Besides the abyssal links of before Stage 6b it covers any subject whose delete event has no `subject_id`, which before `audit:backfill` has run can be an old one. An entity none of whose events has one is simply not found.
- Stage 14: a collapsing connection takes its signatures along without a `signature.delete`, so the trace ends such a signature at the `connection.delete` of its last link. That event is not among the signature's `events`; its id is in `summary.died.eventId`.
- Stage 14: the linked signatures of a connection are looked up through `system_ids`, so for links made by an update before 2026-06-12, which names no system, they are missing.
- Stage 14: response time was not measured on a large map. Only the `nearby` events are capped; the subject's own are not, on the assumption that no one entity has more than some thousands.
- Stage 14, for Stage 15: the local dev DB has not been backfilled (no event has a `subject_id`), so nothing from before can be traced there. Run `audit:backfill` first, or on a copy of it; it takes about a second.
- Stage 14: `audit-prev-sites` fails on this dev DB in one test, because `ap_map.track_abyssal_jumps` still defaults to true there, where migration 0069 set it to false.
- Stage 14: `lastAliveAt` in a `connection.delete` payload is the time of the last jump when nothing happened after it, so the event detail leaves it out for a restricted viewer. The live `mapUpdate` broadcast of that event still carries it to them, because `filterSessionMessage` in `src/lib/realtime/wsServer.ts` does not redact map events. That predates the plan and no stage covers it.
- Stage 15: "the closest query there is" means the narrowest one that still finds every event of the trace. For a connection without its signatures that is its two system names as free text, which the text of each of its events holds, and not two `system:` filters, which also find every other link of either end.
- Stage 15: the trace does not carry the connection's scope, so the page calls an ended connection "Removed" and never "Collapsed", which would be wrong for a stargate or jump bridge.
- Stage 15: the page shows one answer at a time, so it cannot mix two states of Blackout and does not need `useAuditReading`. It has no detail panel; the time of each event opens its details in the log instead.
- Stage 15: the gate test of both audit pages is in `title-delegation`, which needs `RUN_DB_TESTS=1`, so CI skips it like every other permission test.
- Stage 15: its `Done when` named the hidden state for a dormant connection only and asked only for a notice on a capped `nearby` list. A signature whose system is off the map keeps its row and is hidden too, and no pause may be claimed where nearby events were not loaded: before the oldest one kept, or before a connection began, which its signatures' scans can precede.
- Stage 15 review, not planned in any stage: for a life of a few minutes the axis labels repeat, because they show no seconds; a jump of a very light ship reads "0 kt", because `formatWormholeMass` rounds to whole kilotonnes.
- Stage 16: a copied link carries a preset as a preset, as the address bar does, so opened a day later it shows another window; the menu says so. The event's details open regardless. Pinning the preset to two instants was rejected, because the link would then not reopen the same view (another range selected, no Live). A custom range or a zoom gives a fixed link.
- Stage 16: the export menu asks for its own count when it opens, because while Live is on the page's counts can trail the list by half a minute or a histogram bar.
- Stage 16: the CSV is separated by commas. An Excel whose regional settings use `;` for lists (Polish, German) does not split it at the commas on a double click: a line stays in one cell, or breaks at the `;` between two targets or changes or in typed text. So a formula has to be neutralised after a `;`, tab or line break inside a cell too, not only at its start. Importing it through Data > From Text/CSV works.
- Stage 17: the selection of `J` and `K` is apart from the open event, and the details do not follow it. Following would request an event and rewrite the URL for every repeat of a held key, and browsers limit how often a page may do the latter.
- Stage 17: the row menu leaves out "Only removed connections" of `Controls.dc.html`, because the `Done when` does not list it. The facets do the same in two clicks.
- Stage 18: notes can be traced too, but their context menu has no History, because the stage names only systems and connections. Nor does the "Bubbled at" menu of a connection's endpoint dot, which holds only what differs per end.
