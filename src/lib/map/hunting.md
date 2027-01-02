## hunting.ts

**Purpose:** Server-side scoring of a map's k-space systems by the NPC kills within reach of them.
**File:** `src/lib/map/hunting.ts`

---

### huntingOnMap(mapId: bigint, now?: number): Promise<MapHunting>
One row per `visible` highsec, lowsec or nullsec system on the map, scored against the newest hour of `ap_system_stats`. A system with nothing in reach is listed with score 0. J-space and Pochven systems are left out, as they have no hourly data.

When the newest hour began more than `HUNTING_STALE_MS` ago, or there is none, the answer is `{ hour: null, systems: [] }`. A map with no k-space system has an `hour` and no systems.

The gate graph and the hour's NPC kills are shared by all maps and kept in process, one hour at a time. The database is asked for a newer hour only once the next one has begun, at most once a minute, and concurrent callers share one load.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.
- `now` — test seam, epoch milliseconds.

---

### scoreHunting(systemId: number, adjacency: Map<number, number[]>, npcKills: HourlyNpcKills): MapSystemHunting
Pure. Adds up the NPC kills in lowsec and nullsec systems within `HUNTING_MAX_JUMPS` gate jumps of `systemId`, which counts itself. Highsec is travelled through but never counted. Each target's kills are weighted by distance, falling in equal steps from full weight at 0 jumps to none one jump past the limit. A target in reach of two exits counts in full for both.

**Returns:** The total and the `HUNTING_TARGETS` best targets, ordered by their share of the score, then nearer first. Any system among a map's best `HUNTING_TARGETS` by share is therefore listed at its nearest exit.

---

### resetHuntingSnapshot(): void
Test seam: forgets the hour kept in process.

---

### Constants and types
- `HUNTING_MAX_JUMPS` (5 gate jumps), `HUNTING_STALE_MS` (three hours), `HUNTING_TARGETS` (3).
- `HourlyNpcKills` — map of EVE system id to `{ systemName; security; npcKills }`, for the systems with NPC kills in one hour.

### Depends On
- `@/db/client` (`db`), `@/db/schema` (`apMapSystem`, `apSystemStats`, `universeSystem`), `@/lib/map/gateGraph` (`bfs`, `loadGateGraph`)
