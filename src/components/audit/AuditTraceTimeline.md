## AuditTraceTimeline

**Purpose:** The events and jumps of a trace as a list, oldest first.
**File:** `src/components/audit/AuditTraceTimeline.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | For the links to the log |
| subjectType | AuditTraceType | yes | What is traced |
| events | AuditTraceEvent[] | yes | Oldest first |
| runs | AuditJumpRun[] | yes | The jumps to show among the events |
| until | string \| null | yes | The present for a life that goes on, else null |
| isNearbyCapped | boolean | yes | Whether older nearby events were left out, which a line above the list then says |
| completeFrom | string \| null | yes | The instant before which events can be missing (`auditCompleteFrom`); no pause is shown that begins before it |
| tz | 'eve' \| 'local' | yes | Zone of the times and day headings |

### Renders
Day headings, events, runs of jumps, and long pauses as one line with their duration.

### Behaviour & Interactions
- The time of an event opens the log around it, with its details.
- A change of the subject itself shows only what changed. Other events also name their action and targets, and those that are not the subject's own carry a tag saying why they are here.
- A run of jumps names each pilot with a count, and the ship where one pilot used only one.
- Systems and their tags have the colour of their class.
- Change values are cut to one line and notes to two.
- A pilot reads "Hidden" while the events carry no actor, and "Deleted pilot" once their character is gone.

### Exports
- `jumpRunText(run)`: the number of jumps and their mass, as a minimum when the run is partial.

### Depends On
- `@/lib/map/auditTraceView` (`auditTimeline`, `auditEventHref`), `AuditTable` (`ACTION_STYLE`, `targetSeparator`), `AuditTargetLabel`, `@/lib/map/auditDescribe`, `@/lib/map/auditQuery`, `@/lib/map/auditTime`, `@/lib/eve/wormholeFormat`
