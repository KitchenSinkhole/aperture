## useRecentKills.ts

**Purpose:** Client hook holding one view of the recent kills in a map's systems.
**File:** `src/components/map/useRecentKills.ts`

---

### useRecentKills<V extends MapKillView>(mapId: string, view: V, systemsKey: string, enabled = true): MapKillRows[V][]
While `enabled`, fetches `GET /api/map/[mapId]/recent-kills?view=<view>` at once, every minute, about ten seconds after a `killmail` `systemNotification` for the map (a burst shares one fetch; pings are ignored), and whenever `mapId`, `view` or `systemsKey` changes. Empty until the first answer for the current map and view, and again once disabled. A failed fetch keeps the previous answer. Must be used within a `RealtimeProvider`.

**Parameters:**
- `mapId` — the map.
- `view` — which view of the kills to fetch; it decides the row type.
- `systemsKey` — any string identifying the set of systems on the map.
- `enabled` — whether the data is wanted; nothing is fetched otherwise.

### Depends On
- `useRealtimeEvents` (`@/lib/realtime/useRealtime`), `systemNotificationLoadSchema` (`@/lib/realtime/protocol`)
