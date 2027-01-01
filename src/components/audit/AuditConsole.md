## AuditConsole

**Purpose:** The audit page of one map: header, query bar, facets, time controls, result line, event table and detail panel for the view in the URL.
**File:** `src/components/audit/AuditConsole.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map whose log to show |
| mapName | string | yes | Shown beside the title, linking to the map |

### Renders
A header with the EVE/Local switch; `AuditQueryBar`; `AuditFacets`; `AuditTimeControls`; a line with the view's event, removal and pilot counts, how many events are loaded in how many rows, "Group bursts" and the sort; then `AuditTable` beside `AuditDetailPanel`. On a narrow screen the panel is fixed to the bottom.

### Behaviour & Interactions
- The URL is the only home of the view (`src/lib/map/auditQuery.md`). Query, range, sort and grouping changes add a history entry; zone and open event replace the current one. None of them makes a server render.
- A view with any unreadable part is never requested. Its errors show under the query bar, and a button in place of the log leaves those parts out of the view.
- Editing the query keeps the parts of it that cannot be read. Any change to the view resets its other unreadable parameters to their defaults.
- The time controls are absent while a URL parameter cannot be read, because the range shown would be a default. An error in the query alone leaves them.
- "Show ±5 min around this" removes every filter, the one that hides automation included, and zooms to the event; "Reset zoom" restores the range but not the filters.
- Errors the API returns for the view, such as a query that is too large, show in the same place.
- Rows and counts are requested separately, so rows never wait for the counts. Changing zone, grouping or the open event requests no list again.
- The next page loads as the end of the list nears the screen, in either sort direction. A failed page waits for "Try again".
- At most `MAX_LOADED_ROWS` events are held. At the limit the list asks for a narrower view.
- Bursts are grouped over all loaded rows, so one can span pages.
- Removals are summed from the summary's buckets, because its facets ignore the view's own filter on their key. The pilot count is left out while an `actor:` filter is set.

### Depends On
- `AuditQueryBar`, `AuditFacets`, `AuditTimeControls`, `AuditRangePicker` (`AuditZoneSwitch`), `AuditTable`, `AuditDetailPanel`, `useAuditData` (`useAuditFeed`, `useAuditSummary`)
- `@/lib/map/auditQuery`, `@/lib/map/auditBursts`, `@/lib/map/auditTime` (`auditSpanAround`), `@/components/ui/button`
