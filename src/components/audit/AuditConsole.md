## AuditConsole

**Purpose:** The audit page of one map: header, query bar, facets, time controls, result line, event table and detail panel for the view in the URL.
**File:** `src/components/audit/AuditConsole.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map whose log to show |
| mapName | string | yes | Shown beside the title, linking to the map |

### Renders
A header with the EVE/Local switch and the Live toggle; `AuditQueryBar`; `AuditFacets`; `AuditTimeControls`; a line with the view's event, removal and pilot counts, how many events are loaded in how many rows, `AuditExportMenu`, "Group bursts" and the sort, with the main keys named between on a wide screen; then `AuditTable` beside `AuditDetailPanel`. On a narrow screen the panel is fixed to the bottom.

### Behaviour & Interactions
- The URL is the only home of the view (`src/lib/map/auditQuery.md`). Query, range, sort and grouping changes add a history entry; zone and open event replace the current one. None of them makes a server render.
- A view with any unreadable part is never requested. Its errors show under the query bar, and a button in place of the log leaves those parts out of the view.
- Editing the query keeps the parts of it that cannot be read. Any change to the view resets its other unreadable parameters to their defaults.
- The time controls are absent while a URL parameter cannot be read, because the range shown would be a default. An error in the query alone leaves them. The EVE/Local switch and the Live toggle are absent while any part of the view cannot be read, the query included.
- "Show ±5 min around this" removes every filter, the one that hides automation included, and zooms to the event; "Reset zoom" restores the range but not the filters.
- The export covers the time window the list shows, whole, however many of its events are loaded.
- A copied link is the address of the view as it is, an open event included. "Copy link to this event" keeps the filters and range. A preset in a link counts back from when it is opened, and the event's details open whether or not the range still holds it.
- Errors the API returns for the view, such as a query that is too large, show in the same place.
- Rows and counts are requested separately, so rows never wait for the counts. Changing zone, grouping or the open event requests no list again. Choosing the preset that is already selected reads the view again from now.
- The next page loads as the end of the list nears the screen, in either sort direction. A failed page waits for "Try again".
- At most `MAX_LOADED_ROWS` events are held. At the limit the list asks for a narrower view.
- `J` and `K` move the selection through the list, `Enter` opens the selected event's details or its burst, `Esc` closes the details, and `/` goes to the query bar. The details stay on their event while the selection moves. The keys of the row menu act on the selected row (`AuditTable`, `AuditRowMenu`).
- An open event is selected at first. The selection lasts through changes of the view: if the next list has its row it stays there, else `J` and `K` go on from where it was in the log.
- **Live** is off when the page opens and is not in the URL. It is available for a preset, or a range that ends ahead of the server's clock, and stops when that end passes. Without it, the list, counts and histogram stay on the range as it was when the view was read.
- While the newest end of the list is in view, new events join it, and those older than a preset leave at the other end, also when nothing new happens. Sorted oldest first, the list scrolls along. Moving to the newest row with `J` or `K` brings that end into view. The counts follow with some delay.
- While the list is scrolled away from there, nothing leaves for its age, and new events wait behind a button that counts them. The button shows them and scrolls to them.
- Where unloaded events lie between the list and the ones that wait, the button starts the list at the ones that wait instead. Sorted oldest first, a note above the list then offers to start over.
- The detail panel stays open when its event leaves the list.
- A failed request for new events is reported above the list, and repeated on the next change or by hand.
- Once any answer shows that Blackout started or lifted, the rows, counts and open details are dropped and read again from the start. The scroll position is lost.
- Bursts are grouped over all loaded rows, so one can span pages.
- Removals are summed from the summary's buckets, because its facets ignore the view's own filter on their key. The pilot count is left out while an `actor:` filter is set.

### Depends On
- `AuditQueryBar`, `AuditFacets`, `AuditTimeControls`, `AuditRangePicker` (`AuditZoneSwitch`), `AuditTable`, `AuditRowMenu` (`Kbd`), `AuditDetailPanel`, `AuditExportMenu`, `useAuditShortcuts`, `useAuditData` (`useAuditReading`, `useAuditFeed`, `useAuditSummary`), `auditFeedState` (`MAX_LOADED_ROWS`)
- `@/lib/map/auditQuery`, `@/lib/map/auditBursts`, `@/lib/map/auditDescribe` (`count`), `@/lib/map/auditTime` (`auditSpanAround`), `@/components/ui/button`, `sonner` (toasts)
