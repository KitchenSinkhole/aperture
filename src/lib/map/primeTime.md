## primeTime.ts

**Purpose:** Server-side read of the usual week of each system on a map, from the source that fits the system and the viewer.
**File:** `src/lib/map/primeTime.ts`

---

### primeTimeOnMap(mapId: bigint, viewerCharacterId: bigint): Promise<MapSystemActivity[]>
One row per `visible` system on the map, in no particular order.

- **Source.** In a J-space system, the summed grids of the corporations that own structures there, each counted once. When those have too few kills (`hasEnoughKills`) or there are none, and in every other system, the system's own grid. Owners with no kills are not named.
- **Status.** `ready` with a grid, `tooFewKills` when zKillboard's answers are in and hold too few, or `notFetched` while there is no grid to show and one that could give it, the system's or an owner's, has no row yet.

**Structure owners are resolved for the viewer.** They come only from `structuresForSystems`, so a structure the viewer may not read, or any structure on a map where they are a guest, affects neither grid, names nor status.

Reads only `universe_activity_grid` and never asks zKillboard.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.
- `viewerCharacterId` — whose structure intel counts.

### Depends On
- `@/db/client` (`db`), `@/db/schema` (`apMapSystem`, `universeActivityGrid`, `universeSystem`), `@/lib/structures/read` (`structuresForSystems`), `@/lib/map/primeTimeHeat` (`hasEnoughKills`)
