## sigSearch.ts

**Purpose:** Pure client-side filter + sort over map signatures for the `sigSearch` panel (`SignatureSearchModule`).
**File:** `src/lib/map/sigSearch.ts`

---

### computeInChainSystemIds(systems, connections, homeMapSystemId): Set<string> | null
Resolves the Home chain: the Home plus every system reachable from it through `wh`-scope connections alone, treated as undirected. `stargate`, `jumpbridge` and `abyssal` connections never extend the chain.

**Returns:** Set of `ap_map_system.id`s (includes the Home), or `null` when `homeMapSystemId` is null or not among `systems`.

---

### buildSigSearchResults(signatures, systems, filters, sortField, sortDir, now, chainSystemIds?): SigSearchRow[]
Filters `signatures` by name (partial, case-insensitive, against `sig.name`), `groupKey`, class kind via the `includeAnomalies` / `includeSignatures` toggles (against `sig.classKind`; a sig with `classKind === null` matches neither toggle and always passes them), effective activity (`effectiveSignatureActivity` — combat/exploration, override-aware; `filters.activity === null` = any), max age in hours (against `sig.createdAt`), security class (against `system.security`), and Home-chain membership (`filters.inChain` against `chainSystemIds`; omitted or `null` `chainSystemIds` leaves it without effect). Joins each surviving sig to its parent `MapSystemNode`; sigs with no matching system are dropped. Sorts by `sigId` / `systemName` / `age` in the requested direction. `now` is a Unix-epoch ms value.

**Returns:** `SigSearchRow[]` — `{ sig, system, ageMs }` ordered per `sortField`/`sortDir`.

---

### Types
- `SigSearchRow` — `{ sig: MapSignature; system: MapSystemNode; ageMs: number }`
- `SigSortField` — `'sigId' | 'systemName' | 'age'`
- `SigSortDir` — `'asc' | 'desc'`
