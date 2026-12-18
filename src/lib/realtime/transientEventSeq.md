## transientEventSeq.ts

**Purpose:** Allocates monotonic ids from `ap_realtime_transient_event_seq` for transient realtime notifies.
**File:** `src/lib/realtime/transientEventSeq.ts`

---

### nextTransientEventId(): Promise\<number\>
One `nextval` per call; gaps are allowed.