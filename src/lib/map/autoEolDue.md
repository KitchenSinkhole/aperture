## autoEolDue.ts

**Purpose:** The rule for when a wormhole is due an age-based EOL estimate, shared by the auto-EOL cron and the clear path of `updateConnection`.
**File:** `src/lib/map/autoEolDue.ts`

No `server-only`: the bare-tsx worker imports it.

---

### LIFETIME_ATTRIBUTE
`'wormholeMaxStableTime'`, the dogma attribute holding a wormhole type's catalogued lifetime in minutes.

---

### readLifetimeAttributeId(executor: typeof db | Tx): Promise<number | null>
Looks up `LIFETIME_ATTRIBUTE` in `universe_dogma_attribute` by name. Null when the SDE lacks it.

---

### autoEolDueSql(lifetimeAttrId: number): SQL<boolean>
A condition over an `ap_map_connection` row aliased `c`: true once `now()` is past `created_at + nominal lifetime − WORMHOLE_EOL_NOMINAL_MS`. Checks nothing about the row's EOL stage, source, scope, dormancy or map; callers add those.

**Nominal lifetime**, read through `universe_type_attribute_effective`:
- **Bound type:** `boundWormholeCodeSql` over the `universe_wormhole` names of the `ap_map_signature` rows bound to the connection. A single non-K162 code gives that type's lifetime.
- **Static fallback:** when no code resolves (no typed sig, or disagreeing codes) and `is_static` is set, the source system's `universe_system_static` whose `target_class` equals the target system's `universe_system.security`, only when exactly one static matches.
- K162-only, untyped non-static, a typed code with no lifetime value, and ambiguous statics are never due.

### Depends On
- `boundWormholeCodeSql` (`src/lib/map/connectionDeathSnapshot.ts`) — the shared bound-signature code rule.
