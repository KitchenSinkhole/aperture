## activityGrid.ts

**Purpose:** The weekly activity grid and the pure helpers for reading it.
**File:** `src/lib/map/activityGrid.ts`

---

### ACTIVITY_GRID_HOURS
The hours in a week, and so the length of every grid: 168.

---

### WEEKDAYS
The weekdays' names, Sunday first, by the weekday number `gridIndex` takes.

---

### gridIndex(weekday: number, hour: number): number
Where an hour sits in a grid. Sunday 00:00 EVE is 0 and Saturday 23:00 is 167.

**Parameters:**
- `weekday` — 0 to 6, Sunday first, as `Date.getUTCDay()` numbers them.
- `hour` — 0 to 23, EVE time.

---

### Types
- `ActivityGrid` — `number[]`, the kills in each hour of the week. Re-exported from `@/types`.
