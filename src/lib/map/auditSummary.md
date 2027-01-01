## auditSummary.ts

**Purpose:** Aggregate reads behind the audit console: histogram and facet counts for a view, and value suggestions for a filter being typed.
**File:** `src/lib/map/auditSummary.ts`

`import 'server-only'`. Assumes the caller has checked `audit_view` and does no scoping beyond `mapId`. Selects events with `auditConditions`, so it counts what the feed shows. Its result types (`AuditSummary`, `AuditSuggestion`, `AuditSuggestKey`) live in `src/types/index.ts`.

---

### summarizeAudit(selection: AuditSelection, now: Date): Promise<AuditSummary>
Counts the events of a selection in total, over time and per facet.

- An open `from` is the map's first shown event, whatever the query finds. An open `to` is `now`, so later events are not counted.
- Buckets start at `from`, are whole seconds long, and number 60 at most, oldest first without gaps. The last one may end after `to`. With an open `from`, a map without events gets one empty bucket.
- Each facet is counted as if the query had no filter on its own key: `type`, `action`, `source` for `automation`, `actor` for `pilots`. A facet can therefore count more events than `total`.
- `automation` is a number of events. `pilots` is a number of different actors, where an account counts once and deleted pilots are left out, and null while actors are hidden.

---

### readSuggestRequest(params, now): { ok: true; request: AuditSuggestRequest } | { ok: false; errors }
Reads `key` (`actor`, `system` or `sig`), `q` and the range from URL parameters. `q` is the text typed so far, not a query, and may be missing. Anything that cannot be read or searched for gives `errors` and no request.

---

### suggestAuditValues({ key, typed, from, to, mapId, hideActors }): Promise<AuditSuggestion[]>
Up to 10 values containing the text, an exact match first, then the most frequent. Only values with events in the range are offered, and `count` is how many events `key:value` alone finds there.

- `actor` matches any character of an account and offers its main. The hint names the matching alt when the main's own name does not match. The whole name of any character of the account is an exact match. Empty while actors are hidden.
- `system` hints the system's security class.
- `sig` hints the system it is in, or the number of systems when the ID was used in several. An ID that is part of longer ones counts their events too, and spellings that differ only in case are one value.
