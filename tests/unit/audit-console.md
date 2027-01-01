## audit-console.test.tsx

**Purpose:** Component coverage for the audit page in `src/components/audit/`, with the API, `IntersectionObserver` and Next.js navigation stubbed.
**File:** `tests/unit/audit-console.test.tsx`

- Requests carry the view without the page-only parameters. A view that cannot be read shows its errors and requests nothing.
- Rows show while the counts are pending and when they fail. Removals come from the buckets, and pilots are left out under an `actor:` filter.
- Loading on scroll in both sort directions, the stop after a failed page, and the row limit.
- Zone, sort, grouping and the open event round-trip through the URL.
- Filters from actor, system and signature clicks, and from the detail panel's actor buttons.
- A burst as one row that opens and marks the selected event it hides.
- No pilot is named while actors are hidden.
