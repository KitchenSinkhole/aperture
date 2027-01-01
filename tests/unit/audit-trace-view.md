## audit-trace-view.test.ts

**Purpose:** Unit coverage for the pure functions of `src/lib/map/auditTraceView.ts`.
**File:** `tests/unit/audit-trace-view.test.ts`

- Addresses of traces, of a single event in the log, and from a trace back to the log in the view it was opened from.
- The log query for a connection alone, with signatures and with nearby events, for a renamed signature, and for events stored without names; the range for each state of a life.
- Runs of jumps and the partial first one.
- From when on a trace is complete: with and without nearby events, and with a capped list.
- Pauses, also after a run that outlasts the events and where events can be missing, and day headings in both zones.
