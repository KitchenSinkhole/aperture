## siteHeat.ts

**Purpose:** Pure scoring for the gas and ore site heatmaps.
**File:** `src/lib/map/siteHeat.ts`

---

### SITE_HEAT_PEAK
The signature count at which site heat is strongest.

---

### computeSiteHeat(signatures: MapSignature[], groupKey: 'gas' | 'ore'): Map<string, number>
Heat in (0, 1] per `ap_map_system.id`, proportional to the number of its signatures in `groupKey` (signatures and anomalies alike), reaching 1 at `SITE_HEAT_PEAK` and staying there. Systems with none are absent.

**Parameters:**
- `signatures` — the map's signatures, across all systems.
- `groupKey` — the group to count.
