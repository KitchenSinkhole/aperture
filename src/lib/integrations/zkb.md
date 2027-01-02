## zkb.ts

**Purpose:** zKillboard REST client for recent kill summaries and weekly activity grids.
**File:** `src/lib/integrations/zkb.ts`

---

### recentKillsForSystem(systemId: number, limit?: number): Promise<RecentKillSummary[]>
Fetches recent kills for one solar system from zKillboard, decodes the response with Zod, honours 420/429 rate-limit responses, and maps killmails into compact sidebar summaries.

**Parameters:**
- `systemId` - EVE solar-system id.
- `limit` - maximum rows returned after decoding.

**Returns:** Recent kill summaries — `killmailId`, ESI `hash`, zKillboard `href`, and zkb `totalValue`. The list endpoint carries nothing else; victim / ship / time / attacker count are resolved from the full ESI killmail (via `hash`) by `@/lib/map/killboard`.

---

### weeklyActivity(entityType: ActivityGridEntity, entityId: bigint): Promise<ActivityGrid | null>
Fetches the kills per hour of the EVE week, over about the last 90 days, for one system or corporation. Hours and days that zKillboard leaves out count as 0.

**Parameters:**
- `entityType` - `'system'` or `'corporation'`.
- `entityId` - EVE id of that entity.

**Returns:** The grid, or null when zKillboard has none: an answer without `activity`, or the "Invalid type or id" error, which it also gives for a real corporation it has no statistics for.

**Throws:** `ZkbRateLimitError`, `ZkbHttpError`, a `ZodError` on an unexpected shape, and a plain `Error` for any other error that zKillboard reports in the body of a 200.

---

### zkbActivitySchema
Zod schema of the part of the stats answer that `weeklyActivity` reads: `activity` by weekday (`'0'` is Sunday), each day an array or an object of hourly counts, and `error`.

---

### ZkbRateLimitError
Error thrown when zKillboard responds with a rate-limit status.

---

### ZkbHttpError
Error thrown for non-OK, non-rate-limit zKillboard responses.
