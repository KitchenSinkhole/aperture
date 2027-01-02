## prime-time/route.ts

**Purpose:** API route returning the usual week of each system on a map, behind the Prime time heatmap.
**File:** `src/app/api/map/[mapId]/prime-time/route.ts`

---

### `GET /api/map/[mapId]/prime-time`
Read-only. Returns `{ ok, systems }`, where `systems` is a `MapSystemActivity[]`. It carries whole weekly grids, so heat for any weekday and hour needs no further request.

**Access:** `map_view`. Structure owners count only as far as the viewer may read the structures, so two viewers of one map can get different answers.

### Depends On
- `@/lib/session` (`getSession`), `@/lib/map/primeTime` (`primeTimeOnMap`), `../../utils` (`requireMapView`), `@/lib/metrics/httpInstrumentation` (`withApiMetrics`)
