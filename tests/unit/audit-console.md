## audit-console.test.tsx

**Purpose:** Component coverage for the audit page in `src/components/audit/`, with the API, `IntersectionObserver` and Next.js navigation stubbed.
**File:** `tests/unit/audit-console.test.tsx`

- Requests carry the view without the page-only parameters. A view that cannot be read shows its errors and requests nothing.
- Rows show while the counts are pending and when they fail. Removals come from the buckets, and pilots are left out under an `actor:` filter.
- Loading on scroll in both sort directions, the stop after a failed page, and the row limit.
- Zone, sort, grouping and the open event round-trip through the URL.
- Filters from actor, system and signature clicks, and from the detail panel's actor buttons.
- A burst as one row that opens and marks the selected event it hides.
- The query bar: typed filters and words become chips that can be removed, a typed error requests nothing, unreadable parts of a shared query are kept until left out, and a refused query shows the API's errors.
- Facets toggle their filters and show the summary's counts.
- Time controls: every preset, zooming to a bar and back to a preset or a custom range, a custom range typed across a zone switch, unedited ends, unusable input, a pasted moment, one in a repeated hour across zone switches, a zone that changes while the picker is open, "Show ±5 min around this", and their absence for an unreadable range.
- Local times survive hydration from a server in another zone.
- Suggestions for `actor:`, `system:` and `sig:` after a pause, chosen by keyboard or click; none for pilots while actors are hidden. The list keeps still while a suggestion is chosen.
- Typing `actor:` on a first view that is unreadable or refused finds out whether actors are hidden.
- No pilot is named while actors are hidden.
