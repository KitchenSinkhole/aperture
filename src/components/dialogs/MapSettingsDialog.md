## MapSettingsDialog

**Purpose:** Consolidated map edit / settings / management / import-export dialog, launched from the `MapCanvas` toolbar.
**File:** `src/components/dialogs/MapSettingsDialog.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| open | boolean | yes | Controlled open state. |
| onOpenChange | (open: boolean) => void | yes | Open-state setter. |
| mapId | string | yes | The open map's id. |
| settings | MapSettings | yes | Seed values (name/scope/type + behavior/tagging flags) from `loadMapSettings`. |
| canManage | boolean | yes | Derived `canManageMap` — reveals the manager-only Roles & Permissions tab. |
| capabilities | MapCapability[] | yes | Delegated capabilities the viewer holds (`resolveMapCapabilities`; a manager holds all) — reveals each management tab. |
| systems | { id; name; alias }[] | yes | Visible map systems for the Auto-tagging Home picker. |
| apiEnabled | boolean | yes | The map's live user API switch (`MapViewData.map.apiEnabled`); reveals the API tab to every viewer while on. |
| apiScopes | ApiScope[] | yes | The map's live exposed API scopes, passed to `MapApiPanel`. |
| onImported | (payloads: MapEventPayload[]) => void | yes | Folds imported event payloads onto the live canvas (wired to the canvas's `onBulkPaste`). |

### Renders
A wide, height-capped tabbed dialog (`Tabs`); the tab-panel area scrolls on its own so a tall tab never pushes the dialog past the viewport. **General** (a name input when the viewer holds `settings_manage`, otherwise the name as static read-only text with no Save button; scope/visibility are always read-only) and **Settings** (per-device display preferences — low-contrast theme, colorblind-friendly mass colours, and wormhole-type-picker grouping toggles) always show. Each management tab is revealed by the viewer's capability: **Behavior** + **Auto-tagging** (`settings_manage`, `MapBehaviorForm` / `MapTaggingForm`), **Webhooks** (`webhooks_manage`, `MapWebhooksPanel`), **Share links** (`share_manage`, `MapSharePanel`), **API** (`MapApiPanel`; shown to every viewer while the map's API is on, and always to a holder of `api_manage`), **Export** (`map_export`), **Import** (`map_import`). **Roles & Permissions** (`MapRolesForm`) shows only for a manager (`canManage`) on a corp map.

### Behaviour & Interactions
- General Save → `updateMapSettingsAction({ mapId, name })` (`settings_manage`); on success calls `router.refresh()` so the reopened dialog reflects the saved values. A name change also reflects live on the canvas via the realtime `map.update` echo. Save is only offered to a viewer holding `settings_manage`; others see the name as static text.
- Settings tab — per-device display preferences (no server round-trip). The **Low-contrast theme** checkbox reads/writes `aperture:low-contrast` via `readLowContrast`/`writeLowContrast` (`@/lib/lowContrast`), which toggles the `low-contrast` class on `<html>` live; off by default. A lazy `useState(readLowContrast)` initializer seeds the checkbox from localStorage on first render — safe because the panel only mounts once the dialog is opened (never during SSR). The root-layout inline script independently applies the class to `<html>` before paint on reload.
- The **Colorblind-friendly mass colors** checkbox reads `useMassPalette` and writes `writeMassPalette` (`@/lib/massPalettePrefs`), switching connection mass colours between the `standard` and `colourblind` palettes; open maps recolour immediately. Off (`standard`) by default.
- Settings tab also holds the wormhole-type-picker pref (`readWhPickerPrefs`/`writeWhPickerPrefs`, `@/lib/wormholePickerPrefs`): **Group wormhole types by category** (`grouped`, on by default), where the grouped view also orders wandering & frig holes by class. Writing notifies the prefs store, so open `WormholeTypeSelect` dropdowns re-render immediately.
- Export → `exportMapOnServer({ mapId })`; on success builds a `Blob` and triggers a download named `aperture-map-<id>-<YYYY-MM-DD>.json`.
- Import → reads the chosen file, `JSON.parse`s it, posts via `importMapOnServer`; on success calls `onImported(payloads)` and toasts a summary, then resets the file input. Invalid JSON / schema-invalid files toast an error (the client wrapper handles HTTP errors).
- Scope is shown as a descriptive label of what kinds of systems the map is meant to hold; type (visibility) is shown read-only and immutable post-create.
- **Management tabs** are revealed per delegated capability (`capabilities`) — a manager holds all; a delegated title-holder sees only the tabs for the features granted to their title. Every tab is re-checked server-side by its capability regardless of what the UI shows. **Roles & Permissions** (delegating features to titles) is manager-only and shown only on a corp map. The audit log lives in its own dialog (`MapAuditDialog`), not here.

### Emits / Calls
- `updateMapSettingsAction`, `exportMapOnServer`, `importMapOnServer`.
- `onImported(payloads)` after a successful import.

### Depends On
- `Dialog`, `Tabs`, `Button`, `Input` primitives; `sonner` toasts; lucide `Download`/`Save`/`Upload`.
- `@/lib/lowContrast` — `readLowContrast` / `writeLowContrast` for the Settings-tab low-contrast toggle.
- `@/lib/massPalettePrefs` — `useMassPalette` / `writeMassPalette` for the Settings-tab mass-colour palette toggle.
- `@/lib/wormholePickerPrefs` — `readWhPickerPrefs` / `writeWhPickerPrefs` for the Settings-tab wormhole-picker grouping toggle.
- `MapBehaviorForm`, `MapTaggingForm`, `MapWebhooksPanel`, `MapSharePanel`, `MapApiPanel`, `MapRolesForm` (`@/components/map/manage/*`) — the management tabs.
