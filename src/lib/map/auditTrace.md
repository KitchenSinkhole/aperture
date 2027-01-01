## auditTrace.ts

**Purpose:** Read layer of the lifespan trace: one system, connection, signature or note with its events, its beginning and end, and for a connection its state over time and its jumps.
**File:** `src/lib/map/auditTrace.ts`

`import 'server-only'`. Assumes the caller has checked `audit_view` and does no scoping beyond `mapId`. Result types (`AuditTrace` and its parts) live in `src/types/index.ts`.

Events are found through the audit columns, so those from before the columns existed appear only once `audit:backfill` has filled them.

---

### readAuditTraceRequest(params): { ok: true; request } | { ok: false; errors }
Reads `type`, `id`, `signatures` (`on` or `off`, default on) and `nearby` (`on` or `off`, default off) from URL parameters. Anything else is an error naming the part, and then there is no request.

---

### traceAuditSubject(params, now: Date): Promise<AuditTrace | null>
The lifespan of one entity. Null when this map has neither the entity nor an event of it.

**Parameters:**
- `params` — an `AuditTraceRequest` plus `mapId` and `hideActors` (Blackout restricts the viewer: rows then carry no pilot, jumps are withheld and `people` is absent).
- `now` — the end of a life that goes on.

**Events**, oldest first, each with its `relation`:
- `own`: every event of the subject.
- `signature` (with `includeSignatures`): events of each signature that was linked to the connection, from its scan until it was last unlinked.
- `nearby` (with `includeNearby`): everything else in the connection's end systems while it lived, or ever in the system. Only the newest 2,000 are returned, and `isNearbyCapped` says when there are more. The other two are not capped.

**Subject:** its `targets` name systems with the tag they have now while the row exists, else with that of the last event that names them all.

**Summary**
- `born` is the first create event; later ones only put an entity back on the map. It is the row's creation time, without an event, when the row is over a minute older than that event or there is none.
- `status` is `lost` when the row is gone, or a system is off the map, and no event says when. A connection deleted with its system before such links had a delete event is one. Its lanes and nearby events run to the last event of its own or of a signature linked to it, also when those signatures are left out.
- `isHidden` is set while the `status` is `alive` but the map does not show the entity. For a connection an end system is off the map, whatever the link's scope, or a wormhole has not been confirmed since; for a signature its system is off the map. A note is never hidden, and a system off the map is `ended` or `lost`.
- A signature without a delete event ends with the connection it was last linked to.
- `stints` lists each time a system was on the map, and `livedMs` adds them up. The system ends with the removal that closed the last stint. An add while it is on the map, or a removal while it is off, is an event that changes neither.
- `changes` and `people` count the `own` and `signature` events, not the `nearby` ones.

**Connection**
- `lanes` are folded from the create events and updates and tile the life. Time before the first stated value takes the previous value that the first change recorded, else its value is null. A field the stored event lacks is never taken from the reader's placeholder.
- `jumps` come from `ap_map_connection_log` while the row exists and from `audit.jumps` of the delete event after that. Null means unknown, an empty list means none was logged. A jump whose pilot or ship no longer resolves is kept without the name.
- `isJumpListCapped` is set when the stored list is full, so older jumps may be missing.
- With actors hidden, `jumpsHidden` stands in for both, whether or not there are jumps, and no jump is read.

**People** are accounts under their main as of now, automation as one, changes by deleted pilots as one, and jumps by an unknown pilot as one.

### Depends On
- `selectAuditEvents`, `toAuditRows`, `KIND_CLASS`, `isOneOf` (`@/lib/map/auditFeed`).
- `parseStoredMapEvent`, `isPositionOnlyEvent` (`@/lib/map/storedMapEvent`).
- `boundWormholeCodeSql`, `MAX_AUDIT_JUMPS` (`@/lib/map/connectionDeathSnapshot`).
- `auditSystemTarget`, `UNKNOWN_SYSTEM`, `UNKNOWN_SIGNATURE` (`@/lib/map/auditDescribe`), `isAuditEventId` (`@/lib/map/auditQuery`), `readMapSystems` (`@/lib/map/mutations/core`).
