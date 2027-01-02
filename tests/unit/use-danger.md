## use-danger.test.tsx

**Purpose:** Tests `useDanger` (`src/components/map/useDanger.ts`), and through it the `enabled` switch of `useRecentKills`.
**File:** `tests/unit/use-danger.test.tsx`

### Covers
- Nothing is fetched while disabled, on a timer or after a live kill; enabling fetches the gangs at once and again after a live kill.
- Disabling forgets the gangs and drops a fetch that was due.
- The clock moves by the minute, and is the present one after being disabled for an hour.
