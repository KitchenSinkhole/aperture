## audit-export.test.ts

**Purpose:** Proves the audit export holds what the feed returns, within its limit, without cells that run or data Blackout hides.
**File:** `tests/integration/audit-export.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds an account with an alt, an outsider, a map with a few events of several kinds and one with just over 10,000. Calls the route handlers with a mocked session and a mocked `getBlackoutStatus`.

### Covers
- JSON and CSV hold the events of the feed in its order, in both sort directions, with filters, and for a range whose ends are both included.
- The cells of a row, an automated event and an alt's.
- Note titles with a formula where a cell can begin, also after spaces, in full-width form, or after a `;`, tab or line break, are marked as text in the CSV; other titles are unchanged. No cell runs when the file is split on commas, `;` or tabs.
- A hard stop at 10,000 events that keeps the first of the view's order, and `isComplete`, also at exactly 10,000.
- With actors hidden: no actor columns or `actor`, no pilot name, no jumps, and `actor:` ignored.
- The download headers and the byte order mark.
- 400 for a missing or unknown format or a query that cannot be read, 401 without a session, 404 for a viewer who cannot see the map.
