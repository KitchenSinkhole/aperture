## auditTime.ts

**Purpose:** Renders audit instants in EVE time or the browser's zone.
**File:** `src/lib/map/auditTime.ts`

---

### auditClock(iso: string, tz: 'eve' | 'local'): { date: string; time: string; ms: string }
The instant as that zone's wall clock shows it: `2026-12-31`, `20:06:41` and `774`. Local time uses the offset in force at that instant.

---

### localUtcOffset(iso: string): string
The browser's offset from UTC at that instant, such as `UTC+2` or `UTC-3:30`.
