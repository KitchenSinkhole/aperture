## waypoint-route.test.ts

**Purpose:** Handler tests for `POST /api/character/waypoint`, with the session and ESI client mocked.
**File:** `tests/unit/waypoint-route.test.ts`

### Covers
- Waypoints are sent in order and only the first clears the existing route.
- Sends for one character run one after another, including after a failure; other characters are not held up.
- A failure stops the sequence and reports how many were set.
- An unusable token, a 401 and a 403 ask for a fresh login; a transient token failure asks for a retry.
- A fourth pending send for a character is refused.
- Empty and oversized lists and another user's character are rejected before any ESI call.
