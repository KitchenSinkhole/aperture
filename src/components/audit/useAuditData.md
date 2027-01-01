## useAuditData.ts

**Purpose:** Hooks that read the audit API for the audit page.
**File:** `src/components/audit/useAuditData.ts`

`params` is the view as `serializeAuditView` writes it, without the parameters only the page uses. Null requests nothing. An answer to a request that is no longer current is never shown.

---

### useAuditReading()
Holds one reading of the page together, so that it never shows two states of Blackout at once.

**Returns:** `{ id, actorsHidden, ask, reload }`
- `ask(url, signal?)`: a GET whose answer belongs to this reading. Rows, counts and details all go through it. When an answer disagrees with an earlier one of the same reading about hidden actors, `id` counts up and `ask` gets a new identity, so its users drop what they have and ask again. Answers to an older reading are ignored.
- `actorsHidden`: the latest known, also while the next reading is pending. Null until an answer has said.
- `reload()`: reads everything again.

---

### useAuditFeed(mapId: string, reading, params: string | null, wantsLive: boolean)
The rows of a view, a page at a time, and the events that come in while it is followed. Needs a `RealtimeProvider`. `reading` is what `useAuditReading` returns.

**The window:** a list keeps the time range its first page was read with. Further pages, and the same view sorted anew, are asked for within it. The exception is a range with a fixed end that Live has not read to that end: sorted anew, it is read up to now.

**Leaving a view:** every change of `params` or of the reading starts the list over, also when it leads back to a view shown before. Nothing but the window outlives it, and new events are fetched only once the first page has come. Where no window stays, `windowId` changes, and the counts are read again with the list.

**Following:** with `wantsLive` and a range that has not ended, the hook subscribes to the map and fetches what is newer than its last answer: once at the start, after each `mapUpdate` of the map and after a reconnect. Changes during a fetch lead to one more. No timer fetches rows.
- Each fetch starts some seconds before the last answer, so an event that commits behind a newer one is found too.
- New events wait until `catchUp`. How they join, which ones do not wait, and what goes at the limit, is in `auditFeedState.md`.
- A page and new events are fetched one after the other, never at once.
- While `isRolling`, rows leave as they become older than a preset reaches back.
- Event kinds that are never broadcast (`AUDIT_ONLY_EVENT_KINDS`) come with the next change that is.

**Returns:** `{ rows, loading, error, refused, isFull, isCut, loadMore, retry, canFollow, isLive, isRolling, isAtNewest, setIsNewestSeen, waitingCount, hasMoreWaiting, catchUp, window, windowId, isWindowMoved, hasMovingStart, joined, liveError, retryLive }`
- `loadMore` appends the next page. It is null while there is nothing to load: a page is pending, the last one failed, the view has ended or `isFull`. Its identity changes with every page.
- `refused`: the parts of the view the API would not read (`AuditQueryError[]`), empty unless that is why there are no rows.
- `isFull`: the view has more rows than `MAX_LOADED_ROWS` allows to hold.
- `isCut`: a list sorted oldest first no longer starts at the view's first event.
- `retry` repeats the request that failed and keeps the loaded rows.
- `canFollow`: the range is a preset or ends ahead of the server's clock. `isLive`: it is followed.
- `setIsNewestSeen(isSeen)`: to be told whether the place where new events join is on the screen. `isAtNewest`: it is, with nothing unloaded before it.
- `isRolling`: followed, at the newest end, and the last fetch for new events succeeded.
- `waitingCount`: the events that came in and are not in `rows` yet, with `hasMoreWaiting` at least so many.
- `catchUp()`: what waits joins the rows and the window moves up to now. Returns the window.
- `window`, `windowId`, `isWindowMoved`, `hasMovingStart` (a preset other than "All"), `joined` (live events that joined `rows`): for `useAuditSummary`.
- `liveError`: why the last fetch for new events failed. `retryLive` repeats it.

---

### useAuditSummary(mapId: string, reading, params: string | null, feed)
`{ data, error }` of the view's counts (`AuditSummary` and `now`), both null while first pending. For a preset, `now` is the end of the window that was counted. They belong to `feed.windowId`: with a new one they are dropped and asked for again. Within it the last counts stand until the next ones:
- while the list rolls, half a minute after an event joined, and otherwise once a bar of the histogram has passed;
- at once when an event joins a list that does not roll, or Live is turned off.

While the list is held they cover the window it is held at.

---

### useAuditTotal(mapId: string, ask, params: string)
`{ total, error }`: how many events the view has, both null while pending. Asks once per `params`.

---

### useAuditSuggestions(mapId: string, params: string | null)
`{ data, error }` of the values for a filter being typed (`AuditSuggestion[]`), both null while pending. `params` is what the suggest route takes: `key`, `q` and the range.

---

### useAuditActorsHidden(mapId: string, isAsked: boolean)
Whether Blackout hides actors from the viewer, for a page whose view has not been answered.

**Returns:** `{ actorsHidden, error }`. `actorsHidden` is null while pending, failed or not asked.

---

### useAuditTrace(mapId: string, subject: { type, id }, include: { signatures, nearby })
`{ data, error, isLoading, retry }` of one entity's lifespan (`AuditTrace` and `now`). The last answer for the same entity, a failure included, stands until the next one, and `isLoading` says that one is pending. `retry` asks again.

---

### useAuditEvent(mapId: string, ask, eventId: string)
`{ data, error }` of one event in full (`AuditLogEvent`), both null while pending.
