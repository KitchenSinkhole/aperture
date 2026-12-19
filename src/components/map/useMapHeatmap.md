## useMapHeatmap.ts

**Purpose:** The viewer's map heatmap settings, persisted in this browser.
**File:** `src/components/map/useMapHeatmap.ts`

---

### useMapHeatmap(): [MapHeatmap, (value: MapHeatmap) => void]
The current choice and its setter. The choice applies to every map, is stored in `localStorage` under `aperture:map:heatmap`, and defaults to `'off'` (also during server render and when the stored value is unrecognised). Every caller in the tab updates together. If storage refuses the write, the choice still holds until reload.

---

### useHeatmapStrength(): [number, (value: number) => void]
The heatmap opacity setting, 0 (invisible) to 1 (opaque), and its setter. Applies to every heatmap on every map, is stored in `localStorage` under `aperture:map:heatmap-opacity`, and defaults to `DEFAULT_HEAT_STRENGTH` (also during server render and when the stored value is not a number from 0 to 1). Shares `useMapHeatmap`'s behaviour across callers and when storage refuses the write.

