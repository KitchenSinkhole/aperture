## auditTime.ts

**Purpose:** Converts between audit instants and the wall clock of EVE time or the browser's zone, and derives ranges from instants.
**File:** `src/lib/map/auditTime.ts`

---

### auditClock(iso: string, tz: 'eve' | 'local'): AuditClock
`AuditClock` is `{ date, time, ms }`. The instant as that zone's wall clock shows it: `2026-12-31`, `20:06:41` and `774`. Local time uses the offset in force at that instant.

---

### localUtcOffset(iso: string): string
The browser's offset from UTC at that instant, such as `UTC+2` or `UTC-3:30`.

---

### auditInstant(clock: AuditClock, tz: 'eve' | 'local', pick?: 'first' | 'last'): string | null
The instant at which that zone's wall clock shows this, the inverse of `auditClock`. Seconds may be left out of `time`. Null for a date or time that does not exist, including a local time skipped as the clocks go forward, and outside the years 1970 to 9999. `pick` chooses between the two instants of a local time that is repeated as the clocks go back; the first by default.

---

### parseAuditMoment(text: string, tz: 'eve' | 'local'): string | null
The instant of the first Discord timestamp in pasted text (`<t:1798747601:F>`), else of the first written date and time, or null. A date and time are separated by a `T` or spaces, with or without seconds and a fraction. A zone after the time wins: `Z`, `UTC`, `GMT`, `EVE`, or an offset such as `+01:00`, `+01` or `UTC-3:30`, in brackets or not. An offset that no zone has makes the text unreadable, and so does AM or PM, or a zone given only by another name (`CET`, `EST`, `Europe/Warsaw`). Zone abbreviations count in any case, so an ordinary word spelled like one right after the time (`20:06 west hole`) makes the text unreadable too. Any other word after the time is ignored. Without a zone, a date with dots is EVE time, as the game writes it, and any other is read in `tz`.

---

### auditSpanAround(iso: string, minutes: number): AuditSpan
The range from `minutes` before the instant to as many after it.

---

### auditBucketSpan(summary: { bucketSeconds, now }, start: string, range: AuditRange): AuditSpan
The range that holds exactly the events counted in the bucket that begins at `start`. `range` is the one the summary was made for: the span ends 1 ms before the next bucket, or with `range`, or with the summary's `now` for a preset.
