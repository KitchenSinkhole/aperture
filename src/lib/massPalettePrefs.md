## massPalettePrefs.ts

**Purpose:** Client-only localStorage read/write for the connection mass-colour palette, exposed as a subscribable store so a change recolours open maps immediately.
**File:** `src/lib/massPalettePrefs.ts`

---

### MassPalette
`'standard' | 'colourblind'`. Selects the wormhole mass colours `connectionStyle` returns; `colourblind` keeps fresh / reduced / critical distinct under red-green colour blindness.

### MASS_PALETTE_KEY
The localStorage key (`'aperture:mass-palette'`).

---

### readMassPalette(): MassPalette
Returns the stored palette, `standard` when unset, unrecognised, or storage is unavailable. Cached and reference-stable between calls (suitable as a `useSyncExternalStore` snapshot); the cache is refreshed by `writeMassPalette`.

### writeMassPalette(palette: MassPalette): void
Persists the palette (swallowing storage errors), updates the cache, and notifies all subscribers.

### subscribeMassPalette(listener: () => void): () => void
Registers a change listener; returns an unsubscribe function.

### useMassPalette(): MassPalette
React hook over the store; re-renders on change. The server snapshot is `standard`.
