## AuditExportMenu

**Purpose:** The "Export" button of the audit page, with a popover that downloads the view as a file or copies a link to it.
**File:** `src/components/audit/AuditExportMenu.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map whose log to export |
| ask | `useAuditReading().ask` | yes | Requests the count as part of what the page shows |
| params | string \| null | yes | The view as the API takes it, in the window the list shows. Null disables the button |
| isNewestFirst | boolean | yes | The view's sort, which decides what is kept above the limit |
| isRangeRolling | boolean | yes | The view's range is a preset that counts back from now |
| onCopyLink | () => void | yes | "Copy link to this view" was clicked |

### Renders
How many events will export, CSV and JSON download links, and "Copy link to this view". Above `AUDIT_EXPORT_LIMIT` the count says that only the newest, or oldest, so many of all are exported.

### Behaviour & Interactions
- The window is taken when the popover opens and kept while it is open, for the count and both files, also when Live moves the list on.
- The count is asked for each time the popover opens. The downloads do not wait for it, and stay available if it fails. With no events they are absent.
- For a rolling range it says that the link counts back from when it is opened.
- Must be keyed by reading and view, so that it closes when what it offers is no longer what the page shows.

### Depends On
- `useAuditData` (`useAuditTotal`), `@/lib/map/auditQuery` (`AUDIT_EXPORT_LIMIT`), `@/lib/map/auditDescribe` (`count`), `@/components/ui/popover`, `@/components/ui/button`
