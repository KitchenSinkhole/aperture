## route-waypoint-menu.test.tsx

**Purpose:** Component tests for `src/components/sidebar/RouteWaypointMenu.tsx` against the real Base UI menu, with the waypoint client and active-character context mocked.
**File:** `tests/unit/route-waypoint-menu.test.tsx`

### Covers
- Route marker: the "Set destination" menu for several, one and no located characters, sending to one or all, Shift+click only opening the menu, the in-flight block and composition with a tooltip trigger.
- Destination name: both actions act directly with one character and open onto the character list with several; "All characters"; the disabled states; Shift+click only opens the menu.
- Per-character path lists, and the success toasts.
