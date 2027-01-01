## audit-feed.test.ts

**Purpose:** Proves the audit log's event routes find, order, page and redact events as the query grammar and Blackout specify.
**File:** `tests/integration/audit-feed.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds two accounts with alts and a pilot who is not in the log, a synthetic region, constellation and three systems, two throwaway maps and one event of every kind, inserted newest first so ids run against time, then fills the audit columns with `runAuditBackfill`. Calls the route handlers with a mocked session and a mocked `getBlackoutStatus`, so it neither reads nor sets the instance's Blackout switch.

### Covers
- A row's descriptor, actor roll-up and source; a canvas drag is absent from the list and the detail route.
- System names, wormhole types, changed values, field labels, signature IDs and pilot names find their rows; `%`, `_` and `\` are literal.
- `actor:` matches through any character of the account; a whole name wins over a partial one for `actor:` and `system:`, for a pilot only if the account is in the map's log.
- Broad and narrow `system:` filters and their exclusions find what a plain comparison of each event's systems finds, whatever number of systems an event has, on a map of 125 systems.
- Repeated keys, different keys and exclusions combine as specified. `type:` and `action:` agree with what each row shows for every kind.
- Both sort directions page without gaps or repeats across events of the same instant; `after` returns only newer rows, also in several pages.
- Range ends are inclusive; no parameters means the last 24 hours without automation.
- Detail returns the stored payload and jumps, and refuses another map's event, an unknown id and an id beyond `bigint`.
- A token event names the token's owner as of now. An older payload shape renders, and an unreadable event is named by its kind.
- With actors hidden, no row or detail carries a pilot name or id, `actor:` is ignored and pilot names find nothing. The detail of a `connection.delete` says that jumps are hidden and gives none, nor `lastAliveAt`, the same whether it stores some, none or no list.
- Malformed instants, instants past the year 9999 in UTC, unknown keys and values, a NUL character, bad cursors and bad limits get a 400 naming the part.
- 401 without a session, 404 for a viewer who cannot see the map.
