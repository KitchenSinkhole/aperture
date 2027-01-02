## primeTime.ts

**Purpose:** Server-side read of the usual week of each system on a map.
**File:** `src/lib/map/primeTime.ts`

---

### primeTimeOnMap(mapId: bigint): Promise<MapSystemActivity[]>
One row per `visible` system on the map, in no particular order.

The `status` is `ready` with the system's grid, `tooFewKills` when zKillboard has no grid or one with too few kills (`hasEnoughKills`), or `notFetched` while the system has no row yet.

Reads only `universe_activity_grid` and never asks zKillboard.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.

### Depends On
- `@/db/client` (`db`), `@/db/schema` (`apMapSystem`, `universeActivityGrid`), `@/lib/map/primeTimeHeat` (`hasEnoughKills`)
