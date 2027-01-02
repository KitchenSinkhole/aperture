## zkb-activity.test.ts

**Purpose:** Unit coverage for `weeklyActivity` (`src/lib/integrations/zkb.ts`) and `gridIndex` (`src/lib/map/activityGrid.ts`), with a stubbed `fetch`.
**File:** `tests/unit/zkb-activity.test.ts`

### Coverage
- A grid starts at Sunday 00:00 and ends at Saturday 23:00.
- The request path for a system and for a corporation.
- A day as a full array, a short array and a sparse object; missing days count as zero.
- No grid for an answer without `activity` or with the "Invalid type or id" error.
- Failures: any other error body with status 200, hours or counts out of shape, 420 and 429 as a rate limit, other bad statuses as an HTTP error.
