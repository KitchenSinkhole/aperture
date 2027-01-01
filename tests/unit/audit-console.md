## audit-console.test.tsx

**Purpose:** Component coverage for the audit page in `src/components/audit/`, with the API, the realtime hooks, `IntersectionObserver` and Next.js navigation stubbed.
**File:** `tests/unit/audit-console.test.tsx`

- Requests carry the view without the page-only parameters. A view that cannot be read shows its errors and requests nothing.
- Rows show while the counts are pending and when they fail. Removals come from the buckets, and pilots are left out under an `actor:` filter.
- Loading on scroll in both sort directions, the stop after a failed page, and the row limit.
- Zone, sort, grouping and the open event round-trip through the URL.
- A system, its tag and a tag change in the colour of the class.
- Filters from actor, system and signature clicks, and from the detail panel's actor buttons.
- The detail panel links to the trace of its event's subject, and not for a map event.
- The detail panel says when Blackout hides a connection's jumps.
- The export menu: how many events it says, also above the limit, for none and when counting fails; the window of its files, which Live does not move while it is open; and copied links to the view and to the open event.
- A burst as one row that opens and marks the selected event it hides.
- Row menu and keyboard: moving, opening and closing by key, also through bursts, across changes of the view and from an open event that Live took out of the list; the pivots offered for each kind of row, for a burst and under Blackout, and what each does by click or key; the text of a copied row; `Enter` on the selected row after its menu closed, however it was opened and closed; and no shortcut in a text field, with a modifier, or while a popup is open.
- The query bar: typed filters and words become chips that can be removed, a typed error requests nothing, unreadable parts of a shared query are kept until left out, and a refused query shows the API's errors.
- Facets toggle their filters and show the summary's counts.
- Time controls: every preset, zooming to a bar and back to a preset or a custom range, a custom range typed across a zone switch, unedited ends, unusable input, a pasted moment, one in a repeated hour across zone switches, a zone that changes while the picker is open, "Show ±5 min around this", and their absence for an unreadable range.
- Local times survive hydration from a server in another zone.
- Suggestions for `actor:`, `system:` and `sig:` after a pause, chosen by keyboard or click; none for pilots while actors are hidden. The list keeps still while a suggestion is chosen.
- Typing `actor:` on a first view that is unreadable or refused finds out whether actors are hidden.
- Live: one request per change and none without one, each new row once and in its place, rows that wait while scrolled away, moving back to the newest row by key, both sort orders, a range that has ended or ends, recounting, reconnects, failures, a catch-up larger than the limit, and a page that is read while an event commits.
- Live on a preset, with a clock that runs: old events leave the list and the counts on an idle map, how often counts are read, the window held while scrolled away, standing still once Live stops, details of an event that leaves, and choosing the same preset again.
- A view that is left and returned to, by sorting twice or through a filter, with answers arriving in either order: no event that waited or commits meanwhile is lost, and the counts and shown ends are those of the list. Also after a failed or pending first page, and for a range that ended. Sorting alone keeps the window and its counts.
- Blackout that starts or lifts under an open page, noticed by scrolling, Live, a new sort or the details: the whole view is read again, and names, rows, counts and notice agree. Also when the list and its counts are read on either side of the change, in every order of arrival, with exactly one more request each.
