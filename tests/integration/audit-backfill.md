## audit-backfill.test.ts

**Purpose:** Proves `runAuditBackfill` fills the audit columns of events stored without them, only claims previous values history determines, and never touches the event itself.
**File:** `tests/integration/audit-backfill.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds a synthetic region, constellation and three systems, and a throwaway map per test; every run is limited to that map.

### Covers
- System, connection, signature and note events get all four columns and the previous values folded from earlier events, across batch boundaries.
- An update with no create before it, a field an old create did not carry, and a type with no wormhole code yield no previous value.
- A `system.added` without an intel note makes the earlier note unknown; one that carries it makes it known again.
- Events get the tags their systems had at the time; tags already recorded are kept.
- A signature update's snapshot informs later events without being reported as its edit.
- `prev.title` is recorded only on a real rename. A settings save records only what earlier saves determine.
- An unreadable or missing payload gets kind-only search text, and later events do not trust what it may have changed.
- Drags are never read; a null rally carried by an edit is not a change, and the rally set before it stays known. A rally set beside another field or a position is an edit.
- Events sharing one instant, or differing by a microsecond, are all reached.
- A second run writes no row, and payload, time and actor stay identical.
- Events committed with their columns are left alone, and a refilled delete keeps its jumps.
