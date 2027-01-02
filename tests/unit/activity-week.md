## activity-week.test.tsx

**Purpose:** Tests the usual week (`ActivityWeek`) as `SystemKillboardModule` shows it, against a stubbed `fetch` and clock.
**File:** `tests/unit/activity-week.test.tsx`

### Covers

- A full grid of 168 cells, shaded by how busy the hour usually is, and the busiest hours in words.
- The outlined current hour, which moves on with the clock.
- The text alternative for screen readers.
- What the numbers count: kills in this system over about the last 90 days.
- Too few kills, a week not fetched yet, and no answer yet, each in words in place of the grid.
- Staying up when the kill feed fails, and being absent without a selected system.
