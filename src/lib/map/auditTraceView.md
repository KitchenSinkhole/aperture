## auditTraceView.ts

**Purpose:** Pure functions behind the lifespan page: addresses of traces and of the log, the log view that matches a trace, and the order of its timeline.
**File:** `src/lib/map/auditTraceView.ts`

Imports neither `server-only` nor the DB client.

---

### auditTraceHref(mapId: string, subject: { type, id }, from?: AuditView): Route | null
The address of an entity's lifespan page. Null for map and access events, and without an id. With `from`, the view of the log it is opened from, it has that zone and carries the rest of the view in the `log` parameter, which is absent at the defaults.

---

### auditBackHref(mapId: string, log: string | null, tz: 'eve' | 'local'): Route
The address of the log in the view a trace's `log` parameter holds, in the given zone. Whatever is absent or cannot be read there is at its default.

---

### auditLogHref(mapId: string, view: Partial<AuditView> & { q: string }): Route
The address of the log, at its defaults apart from what is given.

---

### auditEventHref(mapId: string, event: { id, occurredAt }, tz): Route
The log five minutes either side of an event, without filters, with the event's details open.

---

### auditTraceLogView(trace: AuditTrace & { now }): { q: string; range: AuditRange }
The narrowest query and range of the log that still find every event of the trace. They can find other events too, because no filter selects one entity.
- The range runs from the birth or the first event, whichever is earlier, to the last event, the death, or `now` for a life that goes on.
- Types are filtered unless nearby events are included.
- A connection alone is found by the text of both system names, and with linked signatures or nearby events by `system:` for either end. A system is found by `system:`, a signature by `system:` and every ID it had, a note by its title if that never changed.
- A filter that some event of the trace would fail, because it was stored without the name, is left out.

---

### auditJumpRuns(jumps: AuditTraceJump[], isCapped: boolean): AuditJumpRun[]
Gathers jumps, given oldest first, into runs with pauses of at most 15 minutes. With `isCapped` the first run is marked `isPartial`.

---

### auditCompleteFrom(trace, includesNearby: boolean): string | null
The instant from which the trace holds every event it covers; before it, some can be missing. Null when none are.
- With a capped nearby list it is the oldest nearby event kept.
- For a connection with nearby events it is the birth or the first event of its own, whichever is earlier, because nearby events are read from there while a linked signature can be older. Nearby events in the trace count as included whatever `includesNearby` says.

---

### auditTimeline(events, runs, tz, until: string | null, completeFrom: string | null): AuditTimelineItem[]
Events and runs by their start, with a `day` item where the date changes in the zone, and a `quiet` item for each pause of an hour or more. A pause is measured from the end of everything before it. With `until`, a pause up to that instant is added, marked `isOpen`. No `quiet` item begins before `completeFrom`, where events can be missing.

### Types
- `AuditJumpRun`: `{ from, to, jumps, massKg, isPartial }`.
- `AuditTimelineItem`: an `event`, `jumps`, `day` or `quiet` item.
