## AuditDetailPanel

**Purpose:** Everything stored about one audit event.
**File:** `src/components/audit/AuditDetailPanel.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map the event belongs to |
| ask | `useAuditReading().ask` | yes | Requests the event as part of what the page shows |
| eventId | string | yes | The event to show |
| view | AuditView | yes | The view of the log, which "Trace lifespan" carries along for the way back |
| loadedRow | AuditLogRow \| null | yes | Its row when the table has it, shown while the rest loads |
| onEditQuery | EditAuditQuery | yes | Applies a change to the query |
| onShowAround | (iso: string) => void | yes | "Show ±5 min around this" was clicked, with the event's time |
| onCopyLink | (eventId: string) => void | yes | "Copy link to this event" was clicked |
| onClose | () => void | yes | The close button was clicked |

### Renders
The event in words, its kind and id, its time in both zones, age, actor and source, every change before and after, "Trace lifespan", "Show ±5 min around this", "Copy link to this event", "Only" and "Exclude this actor", and the stored payload and extras as JSON.

### Behaviour & Interactions
- Opens for any event of the map, whether or not the current view contains it. It keeps the last `loadedRow` once the table loses it.
- Must be keyed by reading and event, or it keeps showing the one before.
- Systems and their tags have the colour of their class.
- Values are shown whole. A previous value that was never recorded reads "unknown".
- The age starts from the server's clock and counts on while the panel is open.
- "Trace lifespan" links to the trace of the event's subject. It is absent for map and access events.
- "Only this actor" replaces all `actor:` and `source:` filters. "Exclude this actor" keeps the others. For automation both act on `source:automation`.
- A deleted pilot reads "Deleted pilot", without actor buttons.
- While actors are hidden a pilot reads "Hidden" and has no actor buttons, and a removed connection says that its jumps are hidden during Blackout.

### Depends On
- `useAuditData` (`useAuditEvent`), `AuditTable` (`targetSeparator`), `AuditTargetLabel`, `AuditRowMenu` (`auditActorEdits`), `@/components/ui/button`, `@/lib/map/auditQuery` (`auditActorName`), `@/lib/map/auditTime`, `@/lib/map/auditDescribe` (`duration`), `@/lib/map/auditTraceView` (`auditTraceHref`)
