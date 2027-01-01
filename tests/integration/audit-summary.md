## audit-summary.test.ts

**Purpose:** Proves the audit log's histogram, facet counts and suggestions agree with the event route, and that every audit route bounds its query and is closed without `audit_view`.
**File:** `tests/integration/audit-summary.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds a corporation map with a director, a plain member, an account without a main and an idle pilot, plus an empty map and one whose signature IDs contain each other, then fills the audit columns with `runAuditBackfill`. Calls the route handlers with a mocked session and a mocked `getBlackoutStatus`.

### Covers
- Bucket counts and removals sum to what the feed returns for the same view, and each bucket counts what the range of its bar (`auditBucketSpan`) lists.
- A range may span thousands of years.
- Buckets cover the range without gaps, include both ends, and for "All" start at the map's first shown event whatever the query finds. No parameters means the last 24 hours without automation.
- Each facet equals the feed's rows with that facet's key left out, across combined, repeated and excluded filters. An undone map delete counts as a change.
- Actor suggestions offer the main for an alt's name and only pilots active in the range, an account first when the text is the whole name of any of its characters. System and signature suggestions carry their hints. Every suggestion's count is what its filter finds, also for a signature ID inside longer ones or in another case.
- With actors hidden there are no actor suggestions and no pilot count.
- Repeated terms count once; too many or too long terms, a NUL character, an instant past the year 9999 in UTC and unreadable parameters get a 400.
- Every audit route gives 403 to a map viewer without `audit_view` and 401 without a session.
