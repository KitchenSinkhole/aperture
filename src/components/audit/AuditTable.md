## AuditTable

**Purpose:** The audit log's rows, one per event or burst, with clickable actors and targets, a menu of pivots each, and keys to move through them.
**File:** `src/components/audit/AuditTable.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map, for the addresses of traces |
| groups | AuditLogRow[][] | yes | One entry per row: a single event, or the events of a burst (`groupAuditBursts`) |
| isNewestFirst | boolean | yes | The order of `groups` |
| openId | string \| null | yes | The event whose details are open, to highlight |
| selection | AuditSelection \| null | yes | The row the keyboard acts on |
| view | AuditView | yes | The view of the log: its zone is that of the Time column, and traces carry it along for the way back |
| onSelect | (selection: AuditSelection) => void | yes | A row was clicked, moved to, or its menu opened. Must be stable |
| onOpen | (eventId: string) => void | yes | An event's details were asked for |
| onEditQuery | EditAuditQuery | yes | Applies a change to the query |
| onShowAround | (iso: string) => void | yes | Show everything around this instant |
| onCopyLink | (eventId: string) => void | yes | Copy a link to the event |
| onCopyText | (text: string) => void | yes | Copy a row as text |
| onReachNewest | () => void | yes | `J` or `K` moved to the newest row, after it was scrolled into view |

### Renders
A table with Time (`MM-DD HH:MM:SS.mmm`, full date on hover), Actor, Action, Target and Change columns, and a button for the row's `AuditRowMenu`.

### Behaviour & Interactions
- Clicking an event row selects it and opens its details. Its button or a right click selects it and opens the menu at that place instead. Closing the menu moves the focus to the selected row, so `Enter` acts on that row however the menu was opened.
- `J` and `K` select the next and previous row and move the focus to it. An open burst is a row and so is each of its events. At either end, and from a row that is no longer listed, they still land on a row.
- `Enter` opens the selected event or opens and closes the selected burst. The keys of `AuditRowMenu` act on the selected row. They do nothing while it is not in the list.
- A selected event in a closed burst selects the burst.
- Clicking an actor, system or signature adds its filter to the query; clicking a title searches for it. These clicks do not select the row. Unknown names are not clickable.
- Automation filters to `source:automation`. A pilot reads "Hidden" while the row carries no actor. A deleted pilot reads "Deleted pilot" and is not clickable.
- A burst shows the number of different things it touched, its system and its time span. Clicking it opens or closes it. While closed it is highlighted if it contains the open event.
- A burst stays open while more of it loads. Remount the table (a new `key`) to close all bursts.
- A system and its tag have the colour of its class, as on the map, and so do the values of a tag or destination change.
- Change values are cut to one line and notes to two. The detail panel shows them whole.
- An unknown previous value is left out, so only the new one shows.

### Exports
- `AuditSelection`: `{ id, occurredAt, isBurst }`, a row by one of its events and its place in the log.
- `EditAuditQuery`: `(edit: (query: AuditQuery) => AuditQuery) => void`.
- `ACTION_STYLE`: the glyph and colours of each action.
- `targetSeparator(type)`: what stands between an event's targets, by subject type.

### Local State
- `opened`: ids of events whose bursts are open.
- `menu`: the rows the menu is for, where it was asked for and whether it is open.

### Depends On
- `AuditRowMenu`, `AuditTargetLabel`, `useAuditShortcuts`, `auditFeedState` (`isNewer`), `@/lib/map/auditQuery`, `@/lib/map/auditDescribe`, `@/lib/map/auditTime`, `@/lib/integrations/links` (`ccpImageUrl`), `next/navigation` (`useRouter`)
