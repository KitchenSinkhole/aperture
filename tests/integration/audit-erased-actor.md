## audit-erased-actor.test.ts

**Purpose:** Proves that events of a pilot whose account was deleted stay a pilot's events in the audit log, and that a failed mutation tells the client nothing of its query.
**File:** `tests/integration/audit-erased-actor.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds one user and character, a synthetic region, constellation and system, and a throwaway map with one event by the pilot and one by automation, then deletes the account.

### Covers
- The deletion marks the pilot's event in `actor_erased` and leaves the automated one unmarked.
- The default view and `source:pilot` list the pilot's event, with a null actor; `source:automation` finds only the other.
- During Blackout the row has no `actor`, as for any pilot.
- The summary counts only the other event as automation.
- A trace lists deleted pilots and automation as two people.
- A failed event insert answers with a fixed sentence, while a refused change still says why.
