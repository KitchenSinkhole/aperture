## storedMapEvent.ts

**Purpose:** Reads payloads back out of `ap_map_event`, whose shape is the one current when each event was written.
**File:** `src/lib/map/storedMapEvent.ts`

Carries no `server-only`, so it runs under bare tsx.

---

### parseStoredMapEvent(stored: unknown, prev?: AuditPrev | null): MapEventPayload | null
Validates a stored payload against `mapEventPayloadSchema`, tolerating the shapes older code wrote. Returns null when it cannot be read as any known event. Every reader of history should use this rather than the schema, which rejects most older create events.

- Required fields the payload lacks are filled with placeholders. `describeAuditEvent` renders none of them, but they are not facts: read the stored payload to tell whether an event stated a field, except a dropped null `rallyAt` (below).
- Statics stored as bare labels come back as an empty list. A signature snapshot that cannot be read is dropped.
- A null `rallyAt` beside another field of a `system.updated` is dropped unless `prev.rally` was recorded: older edits and drags carry `rallyAt: null` whatever the system's rally was, so it is neither an edit nor a fact about the rally. A `rallyAt` that holds a time is always kept.

**Parameters:**
- `stored` — the raw `payload` column.
- `prev` — the row's `audit.prev`.

---

### isPositionOnlyEvent: SQL
Boolean condition over `apMapEvent`, never null, matching the canvas drags for which `describeAuditEvent` returns null. Use it negated to leave them out of a query. It recognises older drags that carry a null `rallyAt`; a position beside a `rallyAt` that holds a time is not a drag.
