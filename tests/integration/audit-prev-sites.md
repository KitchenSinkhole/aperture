## audit-prev-sites.test.ts

**Purpose:** Proves the update events committed outside the mutation wrappers record previous values in `audit.prev`: the map settings action and the two auto-tag sites. `jobs/auto-eol.test.ts` covers the auto-EOL cron.
**File:** `tests/integration/audit-prev-sites.test.ts`

Gated on `RUN_DB_TESTS=1`. Seeds one user and character, a synthetic region, constellation and four systems, and a throwaway private map; removes them afterwards. `requireSession` is mocked as the map's owner, and `assignTagOnConnect` is wrapped so a test can act between a tag being computed and committed.

### Covers
- A settings save records the previous name and every submitted toggle, lists only the ones that really changed, keeps the old name in `search_text` and leaves it out of the payload.
- A single toggle, a rename alone, a resubmit of unchanged values, and a tagging-only save, which records no `audit`.
- The Home rides the `map.update` payload when a save sets or clears it, and is left out when a save resubmits it unchanged.
- `foldJumpOntoMap` and `tagOnConnect` record an empty previous tag, and a tag typed after the automatic one was computed.
