## AuditFacets

**Purpose:** Toggle buttons for the audit log's type, action and automation filters, each with its number of events.
**File:** `src/components/audit/AuditFacets.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| query | AuditQuery | yes | Decides which buttons are pressed |
| facets | AuditSummary['facets'] \| null | yes | The counts, or null while there are none; a dash stands in for them |
| onEditQuery | EditAuditQuery | yes | Applies a change to the query |

### Renders
A Type group (system, connection, signature, note, access, map), an Action group (added, changed, removed) and "Hide automation".

### Behaviour & Interactions
- A button adds its filter to the query or removes it. Several of one group combine as OR. "Hide automation" is the filter `-source:automation`.
- Pressing a button whose opposite filter is set replaces that filter.
- Each count ignores the query's filters on the button's own key, so it can exceed the view's total.

### Depends On
- `AuditTable` (`ACTION_STYLE`, `EditAuditQuery`), `@/lib/map/auditQuery`, `@/components/ui/button`
