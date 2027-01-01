## audit-bursts.test.ts

**Purpose:** Unit coverage for burst grouping in `src/lib/map/auditBursts.ts`.
**File:** `tests/unit/audit-bursts.test.ts`

- The minimum of three, and the two-second gap measured from the previous event.
- A burst ends where the acting character, source, kind or first system changes.
- Events without a system stay single; automation and pilots stay apart while actors are hidden.
- The same bursts in both sort directions, and a burst joined across a page boundary in each.
