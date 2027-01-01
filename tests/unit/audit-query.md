## audit-query.test.ts

**Purpose:** Unit coverage for the audit query grammar and view encoding in `src/lib/map/auditQuery.ts`.
**File:** `tests/unit/audit-query.test.ts`

- Parsing: every key, quoting and escapes, exclusion, repeated keys, free text and phrases, case handling, every field by key and by label.
- Errors: unknown keys (including `is:`), missing values, values outside a closed list, unclosed quotes; a rejected part never reaches the query.
- Serializing: canonical form, and parse-after-serialize identity over pairs of awkward values.
- The filter being typed at the end of a query, in and out of quotes.
- Editing: toggling a filter, adding a filter or a phrase once, replacing the opposite filter, and the filter for an event's actor.
- View parameters: absent against empty `q`, a full view, every preset, `from`/`to` over a preset, malformed, out-of-range, missing and reversed instants, the range a zoom started from, defaults for other unreadable parameters.
- `auditRangeBounds` for presets, `all` and a custom range.
- Cursors: round-trip up to the largest event id, and refusal of malformed or oversized ones.
