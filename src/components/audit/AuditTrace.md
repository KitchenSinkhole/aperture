## AuditTrace

**Purpose:** The lifespan page of one system, connection, signature or note.
**File:** `src/components/audit/AuditTrace.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map the entity is on |
| mapName | string | yes | Shown in the header, linking to the map |
| type | AuditTraceType | yes | What kind of entity it is |
| subjectId | string | yes | The id of its row, as in a log row's `subjectId` |

### Renders
A header with the entity's name (systems with their tag, in the colour of their class), hole type, a "static" badge for a static connection, and state (Alive, Hidden, Removed or Gone); tiles for birth, death, time lived, number of changes, and for a connection its cause of death and jumps; `AuditTraceLanes` for a connection; `AuditTraceTimeline` beside "Who touched it", a system's times on the map, the include toggles and a link to the log.

### Behaviour & Interactions
- The URL holds the zone (`tz=local`) and the toggles: `signatures=off` and `nearby=on`, which request the trace again, and `jumps=off`, which only takes the jumps out of the timeline. Any other value means the default. Toggles add a history entry; the zone replaces the current one.
- "Audit log" leads back to the view of the log that the page was opened from, which the URL carries as `log`, in the page's zone. Without it the log opens at its defaults.
- The last answer stays while the next one is pending. A failed request replaces it with the error and "Try again".
- Signature and jump toggles are for connections, and "everything in" for connections and systems.
- "Open these events in the log" leads to the log with the query and range of `auditTraceLogView`.
- A dormant connection, or a signature whose system is off the map, reads as hidden, and a `lost` entity as gone at an unknown time. Neither reads as collapsed.
- Jumps read as hidden during Blackout, not recorded, none logged, or, when the stored list is full, as a minimum.
- While actors are hidden a notice says so, and "Who touched it" and the jump toggle are absent.
- The trace is read once per address and is not followed live.

### Depends On
- `useAuditData` (`useAuditTrace`), `AuditTraceLanes`, `AuditTraceTimeline`, `AuditRangePicker` (`AuditZoneSwitch`), `AuditTable` (`targetSeparator`), `AuditTargetLabel`
- `@/components/ui/button`, `@/lib/map/auditTraceView`, `@/lib/map/auditTime`, `@/lib/map/auditDescribe`, `@/lib/eve/wormholeFormat`
