## audit-describe.test.ts

**Purpose:** Unit coverage for the audit row model built by `src/lib/map/auditDescribe.ts`.
**File:** `tests/unit/audit-describe.test.ts`

- Every kind — `EVENTS` and `EXPECTED` are keyed by `MapEventKind`, so a kind missing from either fails `pnpm typecheck`. Each event is parsed by `mapEventPayloadSchema`, then its subject, action, verb, noun, targets and note are pinned.
- Every descriptor rendered through the `render` helper is checked for full searchability: each verb, noun, target, change label, value and note appears in `auditSearchText`.
- Position-only system and note updates yield `null`; a move combined with an edit does not.
- Changes — unknown against known-empty previous values, all fields of each subject type, signature reset suppression, unlinking, note renames, markdown stripping, map settings.
- System classes and tags — codes per tag scheme, tag and destination changes, and search by class and tag.
- Notes — connection death facts, wormhole signature classification, token owner.
- `auditSystemIds`, and that the module's direct imports exclude `server-only` and the DB.
