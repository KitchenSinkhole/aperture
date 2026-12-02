## character-panel-auto-track.test.tsx

**Purpose:** Component tests for the Characters panel's "Track on new maps" menu item (`src/components/chrome/CharacterPanel.tsx`) with its Server Actions mocked.
**File:** `tests/unit/character-panel-auto-track.test.tsx`

Stubs the Base UI-backed `Sheet`, `Menu`, `Avatar` and `Button` primitives so they render inline in jsdom, and stubs both dialogs out. The mocked actions form a serialized fake server: each call queues and is answered in dispatch order against shared state, as Next.js runs Server Actions one at a time.

### Covers
- An account read queued ahead of a successful setting write does not leave the item showing the old value.
- Two quick toggles that both fail leave the item showing the server's value, with a toast per failure.
