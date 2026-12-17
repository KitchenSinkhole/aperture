## routeZarzakhSync.ts

**Purpose:** Carries a saved "Allow routing through Zarzakh" opt-in to the device's other tabs over a `BroadcastChannel`, so their Account settings checkbox and Routes panel follow without a reload.
**File:** `src/lib/map/routeZarzakhSync.ts`

---

### ROUTE_ALLOW_ZARZAKH_CHANNEL
`'aperture:route-allow-zarzakh'` — the channel name.

---

### announceRouteAllowZarzakh(enabled: boolean): void
Posts the saved value to the device's other tabs. A tab never hears its own announcement. No-op where `BroadcastChannel` is unavailable.

---

### subscribeRouteAllowZarzakh(listener: (enabled: boolean) => void): () => void
Registers a listener for a value another tab saved; returns an unsubscribe function. A message that isn't a boolean is ignored.
