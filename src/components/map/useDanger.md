## useDanger.ts

**Purpose:** Client hook holding the gangs about on a map and the time to weigh them against.
**File:** `src/components/map/useDanger.ts`

---

### useDanger(mapId: string, systems: MapSystemNode[], enabled: boolean): MapDanger
While `enabled`, keeps the `gangs` view of the map's recent kills (`useRecentKills`) and `nowMs`, the start of the current minute, which moves on with the clock. `gangs` is empty until the first answer and while disabled. One call feeds both the danger heatmap's camp labels and its key, so the two always agree. Must be used within a `RealtimeProvider`.

**Parameters:**
- `mapId` — the map.
- `systems` — the map's systems.
- `enabled` — whether the data is wanted; nothing is fetched and the clock is not followed otherwise.

### Depends On
- `useRecentKills` (`./useRecentKills`), `solarSystemsKey` (`@/lib/map/heatmap`)
