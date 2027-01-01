## useAuditData.ts

**Purpose:** Hooks that read the audit API for the audit page.
**File:** `src/components/audit/useAuditData.ts`

`params` is the view as `serializeAuditView` writes it, without the parameters only the page uses. Null requests nothing. An answer to a request that is no longer current is never shown.

---

### useAuditFeed(mapId: string, params: string | null)
The rows of a view, a page at a time.

**Returns:** `{ rows, loading, error, refused, actorsHidden, isFull, loadMore, retry }`
- `loadMore` appends the next page. It is null while there is nothing to load: a page is pending, the last one failed, the view has ended or `isFull`. Its identity changes with every page.
- `refused`: the parts of the view the API would not read (`AuditQueryError[]`), empty unless that is why there are no rows.
- `actorsHidden`: what the last answer with rows said, also while the next view is pending. Null until there is one.
- `isFull`: the view has more rows than `MAX_LOADED_ROWS` allows to hold.
- `retry` repeats the request that failed and keeps the loaded rows.

---

### useAuditSummary(mapId: string, params: string | null)
`{ data, error }` of the view's counts (`AuditSummary`), both null while pending.

---

### useAuditSuggestions(mapId: string, params: string | null)
`{ data, error }` of the values for a filter being typed (`AuditSuggestion[]`), both null while pending. `params` is what the suggest route takes: `key`, `q` and the range.

---

### useAuditActorsHidden(mapId: string, isAsked: boolean)
Whether Blackout hides actors from the viewer, for a page whose view has not been answered.

**Returns:** `{ actorsHidden, error }`. `actorsHidden` is null while pending, failed or not asked.

---

### useAuditEvent(mapId: string, eventId: string)
`{ data, error }` of one event in full (`AuditLogEvent`), both null while pending.

---

### MAX_LOADED_ROWS
The most rows the page holds at once.
