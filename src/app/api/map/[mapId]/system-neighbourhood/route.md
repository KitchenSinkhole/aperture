## system-neighbourhood/route.ts

**Purpose:** Read-only lookup of a solar system plus its stargate neighbours, feeding the add system dialog's current-location suggestions.
**File:** `src/app/api/map/[mapId]/system-neighbourhood/route.ts`

---

### GET /api/map/[mapId]/system-neighbourhood?id=<systemId>
View-guarded (`requireMapView`). Delegates to `getSystemNeighbourhood(id)` and returns `{ ok: true, data: SystemNeighbourhood | null }` — `null` for an id unknown to the SDE, so an unprompted lookup never surfaces an error. A non-numeric `id` is a 400. Existence of the map is not leaked: a missing or non-viewable map returns 404 via the guard.
