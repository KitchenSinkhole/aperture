## hunting/route.ts

**Purpose:** API route returning how much there is to hunt around a map's k-space systems, behind the Hunting grounds heatmap.
**File:** `src/app/api/map/[mapId]/hunting/route.ts`

---

### `GET /api/map/[mapId]/hunting`
Read-only. Returns `{ ok, hunting }`, where `hunting` is a `MapHunting`.

**Access:** `map_view`.

### Depends On
- `@/lib/session` (`getSession`), `@/lib/map/hunting` (`huntingOnMap`), `../../utils` (`requireMapView`), `@/lib/metrics/httpInstrumentation` (`withApiMetrics`)
