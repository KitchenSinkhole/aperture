## AuditRowMenu

**Purpose:** The pivots of one row of the audit log, as data and as a menu.
**File:** `src/components/audit/AuditRowMenu.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| isOpen | boolean | yes | Whether the menu is open |
| pivots | AuditPivot[][] | yes | What it offers, in groups (`auditRowPivots`) |
| at | DOMRect | yes | Where on the screen it was asked for |
| onClose | () => void | yes | An item was chosen, or the menu dismissed. Called while the menu still has the focus |

### Renders
A menu at `at` with the pivots, a line between groups, and the key of each pivot that has one.

### Behaviour & Interactions
- A pivot's key runs it while the menu is open.
- Closing gives the focus to nothing. `onClose` has to place it.
- A pivot with `href` is a link, so it can be opened in a new tab.

### Exports
- `auditRowPivots(rows, actions)`: the pivots that apply to a row, a burst being given as its events: trace (`t`), ±5 minutes around it (`a`), only and exclude its actor (`f`, `x`), only each of its systems, copy link (`l`), copy as text (`c`).
  - No trace for map and access events, or for a burst of several subjects. No link for a burst. No unknown system. No actor pivots while the actor is hidden, or for a deleted pilot.
  - "Only system" replaces all `system:` filters.
- `auditActorEdits(row)`: the query edits behind "only" and "exclude" an event's actor, or null while it is hidden or for a deleted pilot. "Only" replaces all `actor:` and `source:` filters; for automation both act on `source:automation`.
- `AuditRowActions`: the callbacks that pivots run, with the map and the view of the log, which traces carry along for the way back.
- `AuditPivot`: `{ label, shortcut?, href?, run }`.
- `Kbd`: a key as printed on a keyboard.

### Depends On
- `useAuditShortcuts` (`auditShortcutKey`), `@/components/ui/menu`, `@/lib/map/auditDescribe` (`UNKNOWN_SYSTEM`), `@/lib/map/auditQuery`, `@/lib/map/auditTraceView` (`auditTraceHref`)
