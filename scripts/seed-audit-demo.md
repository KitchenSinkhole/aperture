## seed-audit-demo.ts

**Purpose:** Dev-only seed that creates an "Audit Demo" map with months of simulated history, for trying the audit console at production size.
**File:** `scripts/seed-audit-demo.ts`

---

### Usage

```
pnpm exec tsx scripts/seed-audit-demo.ts [--days=180] [--rate=1] [--remove]
```

- `--days` — length of the history, which ends now.
- `--rate` — scales activity; 1 is about 8,500 events a day.
- `--remove` — delete the demo map and its pilots and stop.

Needs the SDE (`pnpm sde:bootstrap`) and one admin character with a corporation, whose corporation owns the map. Prints the addresses of the log and of traces worth opening.

### Behaviour

- **Replaces its own data.** Every run first deletes the previous demo map and the fake pilots (character ids `2_000_001_000–1_999`). Everything happens in one transaction, so a failed run changes nothing. A `VACUUM (ANALYZE)` of `ap_map_event` follows, so that searches run at their settled speed.
- **Local only.** Refuses a `DATABASE_URL` whose host is not this machine.
- **Same columns as the app.** Each payload goes through `mapEventPayloadSchema`, and the audit columns come from `eventAuditColumns`, as in `commitMapEvent`.
- **Silent.** Inserts events directly with triggers off for the transaction: nothing is broadcast and no webhook is enqueued. Foreign keys are not enforced meanwhile, so the script checks them before it commits.
- **Consistent with the map.** Systems, connections, signatures, notes and the jump log that are alive at the end are stored as rows, so the map opens in the state its log describes. The normal cron jobs age them from there.
- The simulation covers every event kind except `map.delete`, `map.restore`, `map.purge` and `api.disabled`.
- The last day holds set pieces: a rolled hole (signature `KTZ-417`), a hole still open (`HSX-204`), one pilot stripping the map six hours before the end, and a note named `;=1+1` for the spreadsheet export.

### Depends On
- `@/lib/map/mutations/core` (`eventAuditColumns`), `@/lib/map/auditDescribe` (`auditSystemIds`), `@/lib/realtime/protocol` (`mapEventPayloadSchema`)
- `@/db/client` (`pool`)
