## audit-time.test.ts

**Purpose:** Unit coverage for the zone conversion and ranges in `src/lib/map/auditTime.ts`.
**File:** `tests/unit/audit-time.test.ts`

- EVE time ignores the browser zone.
- Local time and its offset label, ahead of, behind and at UTC, including a change of day.
- Typed times across both clock changes of a zone: the offset in force, a skipped hour, a repeated hour, and identity with what is shown. Malformed dates and times.
- Pasted moments in every form read, with and without a zone of their own, in each way an offset is written; offsets that no zone has; zones given only by name, words spelled like one and 12-hour times, which are refused, and other words after the time, which are not.
- The range around an instant, and of a histogram bar, the last one included.
