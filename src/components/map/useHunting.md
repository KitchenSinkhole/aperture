## useHunting.ts

**Purpose:** Client hook holding the hunting around a map's k-space systems.
**File:** `src/components/map/useHunting.ts`

---

### useHunting(mapId: string, systems: MapSystemNode[], enabled: boolean): MapHunting | null
While `enabled`, fetches `GET /api/map/[mapId]/hunting` at once, every minute, and whenever the set of solar systems on the map changes. Null until the first answer, and again once disabled or on another map. A failed fetch keeps the previous answer.

**Parameters:**
- `mapId` — the map.
- `systems` — the map's systems.
- `enabled` — whether the data is wanted; nothing is fetched otherwise.

### Depends On
- `solarSystemsKey` (`@/lib/map/heatmap`)
