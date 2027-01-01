## AuditTable

**Purpose:** The audit log's rows, one per event or burst, with clickable actors and targets.
**File:** `src/components/audit/AuditTable.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| groups | AuditLogRow[][] | yes | One entry per row: a single event, or the events of a burst (`groupAuditBursts`) |
| selectedId | string \| null | yes | The event to highlight |
| tz | 'eve' \| 'local' | yes | Zone of the Time column |
| onSelect | (eventId: string) => void | yes | An event row was clicked |
| onEditQuery | EditAuditQuery | yes | Applies a change to the query |

### Renders
A table with Time (`MM-DD HH:MM:SS.mmm`, full date on hover), Actor, Action, Target and Change columns.

### Behaviour & Interactions
- Clicking an actor, system or signature adds its filter to the query; clicking a title searches for it. These clicks do not select the row. Unknown names are not clickable.
- Automation filters to `source:automation`. A pilot reads "Hidden" while the row carries no actor.
- A burst shows the number of different things it touched, its system and its time span. Clicking it opens or closes it. While closed it is highlighted if it contains the selected event.
- A burst stays open while more of it loads. Remount the table (a new `key`) to close all bursts.
- Change values are cut to one line and notes to two. The detail panel shows them whole.
- An unknown previous value is left out, so only the new one shows.

### Exports
- `EditAuditQuery`: `(edit: (query: AuditQuery) => AuditQuery) => void`.
- `ACTION_STYLE`: the glyph and colours of each action.
- `targetSeparator(type)`: what stands between an event's targets, by subject type.

### Local State
- `opened`: ids of events whose bursts are open.
