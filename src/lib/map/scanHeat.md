## scanHeat.ts

**Purpose:** Pure scoring of how badly each map system needs scanning, for the scanning heatmap (no `Date.now()` — callers pass `nowMs`).
**File:** `src/lib/map/scanHeat.ts`

---

### computeScanHeat(systems: MapSystemNode[], signatures: MapSignature[], thresholdMinutes: number, nowMs: number): Map<string, number>
Returns a heat in (0, 1] per `ap_map_system.id`. Systems needing no attention are absent.

- A system with no signatures: full heat if it is J-space (`isWormholeSystem`), none otherwise.
- Each unscanned signature (`isUnscanned`) adds heat.
- A system whose newest signature update is older than `thresholdMinutes` gains staleness heat, which rises with age up to a ceiling below full heat at a few times the threshold. An unparseable timestamp is not stale.
- The two add together, capped at 1.

**Parameters:**
- `systems` — the map's systems.
- `signatures` — the map's signatures, across all systems.
- `thresholdMinutes` — the viewer's effective stale threshold.
- `nowMs` — current epoch ms.
