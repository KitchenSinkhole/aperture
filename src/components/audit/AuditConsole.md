## AuditConsole

**Purpose:** The audit page of one map: header, result line, event table and detail panel for the view in the URL.
**File:** `src/components/audit/AuditConsole.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map whose log to show |
| mapName | string | yes | Shown beside the title, linking to the map |

### Renders
A header with the EVE/Local switch; a line with the view's event, removal and pilot counts, how many events are loaded in how many rows, "Group bursts" and the sort; then `AuditTable` beside `AuditDetailPanel`. On a narrow screen the panel is fixed to the bottom.

### Behaviour & Interactions
- The URL is the only home of the view (`src/lib/map/auditQuery.md`). Query, sort and grouping changes add a history entry; zone and open event replace the current one. None of them makes a server render.
- A view with any unreadable part shows its errors and a link to the default view, and requests nothing.
- Rows and counts are requested separately, so rows never wait for the counts. Changing zone, grouping or the open event requests no list again.
- The next page loads as the end of the list nears the screen, in either sort direction. A failed page waits for "Try again".
- At most `MAX_LOADED_ROWS` events are held. At the limit the list asks for a narrower view.
- Bursts are grouped over all loaded rows, so one can span pages.
- Removals are summed from the summary's buckets, because its facets ignore the view's own filter on their key. The pilot count is left out while an `actor:` filter is set.
- Under Blackout a notice says that actors are hidden.

### Depends On
- `AuditTable`, `AuditDetailPanel`, `useAuditData` (`useAuditFeed`, `useAuditSummary`)
- `@/lib/map/auditQuery`, `@/lib/map/auditBursts`, `@/components/ui/button`
