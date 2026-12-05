## signature-search-module.test.tsx

**Purpose:** Component tests for the "Home chain only" filter of `src/components/sidebar/SignatureSearchModule.tsx`.
**File:** `tests/unit/signature-search-module.test.tsx`

Renders the real module over two systems with one signature each, both as static markup and mounted in jsdom.

### Covers
- Ticked: the checkbox renders checked, signatures outside the Home chain are hidden, and a wormhole-linked system's signatures show.
- Unticked: every signature shows.
- No Home: the checkbox is absent and every signature shows.
- Prop changes: results follow a changed connection list, connection scope and Home.
- Clicking the checkbox commits the filters with `inChain: false`.
