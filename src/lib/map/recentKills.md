## recentKills.ts

**Purpose:** Server-side reads of the recent kills in a map's systems.
**File:** `src/lib/map/recentKills.ts`

---

### recentMapKills(mapId: bigint): Promise<RecentMapKill[]>
The `universe_killmail` rows within `KILL_HEAT_WINDOW_MS` whose solar system is a `visible` system on the map, newest first, limited to the `KILL_HEAT_PEAK` newest of each system. Only cached kills are known: those the zKB live feed saw while the system was on an active map, plus any the system killboard fetched.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.

### latestMapKills(mapId: bigint): Promise<RecentMapKill[]>
At most one row per `visible` system on the map: its newest cached kill within `LATEST_KILL_WINDOW_MS`.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.

### iskDestroyedOnMap(mapId: bigint): Promise<MapSystemIskDestroyed[]>
The summed `total_value` of cached kills within `ISK_HEAT_WINDOW_MS`, per `visible` system on the map, added up in SQL. Kills without a value are ignored, and a system with no valued kill has no row.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.

### gangsOnMap(mapId: bigint, viewerCharacterId: bigint): Promise<MapGang[]>
The gangs behind the cached kills within `GANG_WINDOW_MS` in the map's `visible` systems, grouped by `findGangs`. Gangs mostly of the viewing character's own side, by the corporation and alliance in `ap_character`, are left out. Each gang's camps are judged against the stargates of those systems; a gate without a stored position is ignored.

**Parameters:**
- `mapId` — the map; the caller is responsible for the view check.
- `viewerCharacterId` — the character the answer is for.

---

### Depends On
- `@/db/client` (`db`), `@/db/schema` (`apCharacter`, `apMapSystem`, `universeKillmail`, `universeStargateEdge`, `universeSystem`), `@/lib/map/gangs` (`findGangs`, `GANG_WINDOW_MS`), `@/lib/map/killHeat` (`KILL_HEAT_PEAK` and the window lengths)
