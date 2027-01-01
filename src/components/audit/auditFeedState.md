## auditFeedState.ts

**Purpose:** Pure state transitions of the audit page: its loaded rows with their pages, live events, rolling window and row limit, and the reading they belong to.
**File:** `src/components/audit/auditFeedState.ts`

`useAuditFeed` keeps an `AuditFeedState` and applies these to it. `rows` and `waiting` are in the view's order and share no event. The log between the first and last of `rows` is complete. All rows and the pages still to load lie in `window`.

---

### MAX_LOADED_ROWS
The most events held, `rows` and `waiting` together.

---

### EMPTY_FEED
The state before anything was read.

---

### auditWindow(range: AuditRange, now: string): AuditSpan
The time a range covers at `now`, with both ends set. It never ends later than `now`, unless the range starts after it.

---

### emptied(previous, { viewKey, key, sort }, keepsWindow = true): AuditFeedState
Starts over with nothing loaded; `visit` counts up. With the same `viewKey`, which leaves out the sort, the window, its `windowId` and the number of joined events stay, if there was a window and `keepsWindow` is true. Otherwise `windowId` is new.

---

### withFirstPage(feed, range, page): AuditFeedState
Adds the first page to an `emptied` list, in the window the view has or else the range as of the answer.

---

### withFailure(feed, error, refused): AuditFeedState
The `emptied` list stays empty, because its first page could not be read.

---

### withNextPage(feed, page): AuditFeedState
Appends a page. Events it shares with `waiting` leave there once they are in `rows`. Rows over the limit are left out, and `nextCursor` stays behind the last one kept. Rows older than the window are left out.

---

### withLiveRows(feed, { since, rows, isComplete, now }): AuditFeedState
Adds events the feed does not hold to `waiting`. Events that the pages still to load will bring are left to them. Sorted oldest first with pages still to load, an event that belongs before the last loaded row goes into `rows` at once. Must not overlap with the request for a page. 
With `isComplete` false, only the newest events after `since` were read. What waited from before those is let go, and the rest keeps waiting. If nothing waits then, the loaded rows that lie before what was read are left to further pages, or `isCut` is set. Sorted oldest first with pages still to load, it is the loaded rows from `since` on that are left to those pages.

Over the limit, the oldest rows go, and some more than needed so that scrolling can load again. Newest first, `nextCursor` moves to the last row kept. Oldest first, they are gone from the top and `isCut` is set. Some rows always stay: past that, the oldest of `waiting` go, and `letGo` counts them.

---

### withCaughtUp(feed, range, now): AuditFeedState
Moves the window up to `now`, or to `readUpTo` unless the feed `isCaughtUp`. `waiting` joins `rows`, and rows older than the window leave. Where unloaded events lie between the two (`letGo`, or pages to load sorted oldest first), the list starts again at the oldest of `waiting`; then `nextCursor` continues behind it, or `isCut` is set.

---

### nextWindow(feed, range, now): AuditSpan
The window `withCaughtUp` moves to.

---

### withLiveStopped(feed): AuditFeedState
Keeps rows and window, and forgets `waiting`. `readUpTo` goes back to the end of the window, so that those events are read again.

---

### isNewer(a, b): boolean
Whether `a` comes after `b` in the log, by `occurredAt` and then `id`.

---

### withAnswer(reading: AuditReading, id: number, actorsHidden: boolean): AuditReading
Records what an answer to reading `id` says about hidden actors. If it disagrees with an earlier one, the next reading begins. Returns the same object for an older `id` or when nothing changes.

---

### Types
- `AuditFeedState`: the state above.
- `AuditReading`: `{ id, answered, actorsHidden }`, where `answered` is null until the reading has an answer.
- `LiveRows`: new events, from when on they were asked for, whether they are all, and the server's clock.
- `Envelope`: `{ now, actorsHidden? }`, what the routes that read events add to their data.
