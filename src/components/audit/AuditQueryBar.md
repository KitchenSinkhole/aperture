## AuditQueryBar

**Purpose:** The audit page's search box: the query as removable chips, a field to type more of it, and value suggestions.
**File:** `src/components/audit/AuditQueryBar.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | The map whose log is searched |
| query | AuditQuery | yes | The readable part of the URL's query, shown as chips |
| errors | AuditQueryError[] | yes | What is wrong with the view in the URL, shown under the bar |
| rangeParams | string | yes | The view's range as URL parameters; suggestions come from its events |
| actorsHidden | boolean \| null | yes | Whether Blackout hides actors from the viewer; null if no answer for the view has said |
| onEditQuery | EditAuditQuery | yes | Applies a change to the query |
| onClear | () => void | yes | Removes every filter and word |

### Renders
One chip per filter and per free-text phrase, excluded filters in red as "not <key>", then the text field and "Clear all". While open, a panel below with suggestions and a list of the filter keys. Errors and the Blackout notice stand under the bar.

### Behaviour & Interactions
- Nothing typed reaches the query before Enter. Enter adds every typed filter and word at once. If any part cannot be read, none is added, its error shows under the bar and the text stays to be corrected.
- Ending the text with `actor:`, `system:` or `sig:` suggests values from the view's range, requested after a pause in typing. The heading says which text they match, because those for a shorter text stay until the next ones are asked for. While one is chosen the list does not change.
- The arrow keys choose a suggestion and Enter or a click adds it, with the exclusion typed in front. Other typed text stays in the field. Without a chosen suggestion, Enter takes the text as typed, so partial values can be searched for.
- The panel opens on typing, a click in the field or an arrow key. It closes on Escape, on Enter and when the field loses focus.
- `/` pressed elsewhere on the page moves the focus to the field.
- While actors are hidden, a notice says that actor filters are unavailable, their chips are dimmed, and no actor suggestions are requested. If `actorsHidden` is null, the bar finds out with a request of its own once `actor:` is typed, and holds actor suggestions back until the answer.

### Depends On
- `useAuditData` (`useAuditSuggestions`, `useAuditActorsHidden`), `useAuditShortcuts`, `AuditTable` (`EditAuditQuery`), `@/lib/map/auditQuery`, `@/components/ui/button`

### Local State
- `draft`: typed text that is not in the query yet.
- `draftErrors`: what Enter found wrong with it, until it is edited.
- `isOpen`, `activeValue`: whether the panel is open, and the chosen suggestion.
- `hasTypedActor`: whether `actor:` has been typed since the page opened.
