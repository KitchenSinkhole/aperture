## useRecentKills.ts

**Purpose:** Client hook holding the recent kills in a map's systems.
**File:** `src/components/map/useRecentKills.ts`

---

### useRecentKills(mapId: string, view: MapKillView, systemsKey: string): RecentMapKill[]
Fetches `GET /api/map/[mapId]/recent-kills?view=<view>` on mount, every minute, about ten seconds after a `killmail` `systemNotification` for the map (a burst shares one fetch; pings are ignored), and whenever `mapId`, `view` or `systemsKey` changes. Empty until the first answer for the current map and view. A failed fetch keeps the previous answer. Must be used within a `RealtimeProvider`.

**Parameters:**
- `mapId` — the map.
- `view` — every kill in the last hour, or each system's newest.
- `systemsKey` — any string identifying the set of systems on the map.

### Depends On
- `useRealtimeEvents` (`@/lib/realtime/useRealtime`), `systemNotificationLoadSchema` (`@/lib/realtime/protocol`)
