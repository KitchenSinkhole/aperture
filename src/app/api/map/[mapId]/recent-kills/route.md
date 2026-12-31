## recent-kills/route.ts

**Purpose:** API route returning recent kills in a map's systems, behind the kill heatmaps.
**File:** `src/app/api/map/[mapId]/recent-kills/route.ts`

---

### `GET /api/map/[mapId]/recent-kills`
Read-only. Returns `{ ok, kills: RecentMapKill[] }`. `?view=hour` (the default) gives `recentMapKills`; `?view=latest` gives `latestMapKills`; any other value is a 400.

**Access:** `map_view`.

### Depends On
- `@/lib/session` (`getSession`), `@/lib/map/recentKills` (`recentMapKills`, `latestMapKills`), `../../utils` (`requireMapView`), `@/lib/metrics/httpInstrumentation` (`withApiMetrics`)
