## usePrimeTime.ts

**Purpose:** Client hooks for the usual week of each system on a map, the current hour of the EVE week, and the hour the Prime time heatmap shows.
**File:** `src/components/map/usePrimeTime.ts`

---

### usePrimeTime(mapId: string, systems: MapSystemNode[], enabled: boolean): MapSystemActivity[] | null
While `enabled`, fetches `GET /api/map/[mapId]/prime-time` at once, every five minutes, and whenever the set of solar systems on the map changes. Null until the first answer, and again once disabled or on another map. A failed fetch keeps the previous answer.

**Parameters:**
- `mapId` — the map.
- `systems` — the map's systems.
- `enabled` — whether the data is wanted; nothing is fetched otherwise.

---

### useEveHour(active?: boolean): EveHour
The current hour of the EVE week. It moves on with the clock.

**Parameters:**
- `active` — whether to follow the clock; defaults to true.

---

### usePrimeTimeChoice(active: boolean): PrimeTimeChoice
The hour of the EVE week to show. It starts as the current hour and follows the clock until `choose` is given another, which then stays put; `choose(null)` follows the clock again. The choice is kept only while `active`, and never stored.

**Parameters:**
- `active` — whether the heatmap is showing.

### Depends On
- `solarSystemsKey` (`@/lib/map/heatmap`)
