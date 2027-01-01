## audit-trace.test.ts

**Purpose:** Proves the audit trace route tells one entity's life as its events, rows and jump logs record it.
**File:** `tests/integration/audit-trace.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds two accounts (one with an alt), a synthetic region, constellation, ship and wormhole type, and two throwaway maps. Lives are made with the real mutations; shapes older code wrote are inserted as events. Calls the route handler with a mocked session and a mocked `getBlackoutStatus`.

### Covers
- A connection from create to delete: events oldest first with the linked signature's marked, birth, death, cause, hole type, lanes that tile the life, jumps the same before and after the delete, and changes and jumps per account.
- A signature that goes with its connection ends with it. One that is relinked is followed by the first connection only until then.
- With actors hidden, neither a pilot's name or id nor a jump's time, ship or mass anywhere in the answer for a connection with linked and nearby events, alive or collapsed. Jumps read as hidden also where none were logged or stored.
- An empty jump list against an unknown one, a full list marked as capped, and a jump by an erased pilot kept.
- A connection gone without a delete event is `lost`, not alive. The events of its linked signatures after its own last one are found and counted, and its life runs to the last of them, whether or not they are included.
- A lane is unknown where the stored create lacks the field, unless a later change recorded the previous value. An estimated EOL stage and a confirmed one are separate segments.
- A stargate or jump-bridge link is hidden while either end system is off the map, and a signature while its own is.
- A dormant and restored connection is one life; a birth missing from the log comes from the row.
- Nearby events are bounded by the connection's life and count as nobody's changes.
- A system over two stints, a note, and automation counted as one.
- A repeated removal of a system adds no stint, moves no death and leaves the time lived known.
- The log finds every event of a trace by the query and range that `auditTraceLogView` makes from it, and for a connection, signature or note alone nothing else here.
- 404 for another map's subject, another type's id and an unknown id; 400 naming each unreadable parameter; 401 without a session and 404 for a viewer who cannot see the map.
