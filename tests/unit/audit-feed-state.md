## audit-feed-state.test.ts

**Purpose:** Unit coverage for `src/components/audit/auditFeedState.ts`.
**File:** `tests/unit/audit-feed-state.test.ts`

- The limit holds over thousands of live events, waiting ones included, and the list stays complete between its ends, also when a late event sits behind the cut.
- Waiting events that are let go stay counted, and a catch-up larger than the limit leaves the rest to load or marks the list as cut. One that brings events again keeps those that wait, and counts no loaded row as new.
- Newest first, the next page continues from the last kept row. Oldest first, rows go from the top and do not come back as new.
- Oldest first with pages still to load, an event that commits late joins the loaded rows in its place.
- A page is cut at the limit, and a waiting event cut off it keeps waiting.
- The window of a preset: rows leave it in both orders, pages end with it, it goes no further than events were read, it stays across a new sort and when Live stops, and a list that never had one gets a new `windowId`.
- Two answers that disagree about Blackout start one new reading, in either order, and answers to the one before are ignored.
