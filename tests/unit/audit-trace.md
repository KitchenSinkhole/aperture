## audit-trace.test.tsx

**Purpose:** Component coverage for the lifespan page in `src/components/audit/`, with the API and Next.js navigation stubbed.
**File:** `tests/unit/audit-trace.test.tsx`

- The tiles, lanes, markers, timeline and people of a collapsed connection, with a lane segment of unknown value and quiet pauses.
- Include toggles request the trace again and round-trip through the URL; the jump toggle and the zone request nothing.
- The last answer stays while the next is pending; a failure can be tried again, and one without an answer names the lifespan.
- No pause before a connection began while its end systems are included.
- A birth without an event in the log.
- "Audit log" leads back to the view the page was opened from, also after a toggle.
- The link to the log carries a readable view with the range of the life and the zone.
- Jumps that are not recorded, none, hidden during Blackout, or only a minimum.
- No pilot and no jump while actors are hidden.
- A dormant, a lost and a living connection, none of which reads as collapsed.
- A system's stays, and a capped list of nearby events: the note, and no pause where events are missing.
- A signature that is hidden with its system.
- A signature that ended with its connection.
