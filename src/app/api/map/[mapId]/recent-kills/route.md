## recent-kills/route.ts

**Purpose:** API route returning recent kills in a map's systems, behind the kill heatmaps.
**File:** `src/app/api/map/[mapId]/recent-kills/route.ts`

---

### `GET /api/map/[mapId]/recent-kills`
Read-only. Returns `{ ok, kills }`, where `kills` holds the view's `MapKillRows` type. Any other `?view=` is a 400.

| `?view=` | Read | Rows |
|---|---|---|
| `hour` (default) | `recentMapKills` | `RecentMapKill[]` |
| `latest` | `latestMapKills` | `RecentMapKill[]` |
| `value` | `iskDestroyedOnMap` | `MapSystemIskDestroyed[]` |
| `gangs` | `gangsOnMap` | `MapGang[]` |

`gangs` depends on the viewer: gangs mostly of the active character's player corporation or alliance are left out. The answer names no pilot, corporation or alliance, and gives no kill positions, only the gates that are camped.

**Access:** `map_view`.

### Depends On
- `@/lib/session` (`getSession`), `@/lib/map/recentKills` (`recentMapKills`, `latestMapKills`, `iskDestroyedOnMap`, `gangsOnMap`), `../../utils` (`requireMapView`), `@/lib/metrics/httpInstrumentation` (`withApiMetrics`)
