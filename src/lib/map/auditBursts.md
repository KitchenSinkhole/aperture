## auditBursts.ts

**Purpose:** Groups neighbouring audit rows that one act produced, such as a signature paste.
**File:** `src/lib/map/auditBursts.ts`

---

### groupAuditBursts(rows: AuditLogRow[]): AuditLogRow[][]
Splits rows into groups, in the order given, that together hold every row once. A group is a burst of three or more, or a single event.

- A burst is unbroken: same acting character, kind and first system, each event within two seconds of the one before.
- The same events form the same bursts in both sort directions. Group all loaded rows at once, so a burst that spans two pages stays whole.
- Events that touch no system are never grouped.
- While actors are hidden, rows name no character, so neighbours by different pilots can share a burst. Automation stays apart from pilots.
