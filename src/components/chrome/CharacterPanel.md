## CharacterPanel

**Purpose:** Slide-in `Sheet` (opened from the header character chip) that lets the user choose which of their characters Aperture tracks on the currently-open map, manage each character's account-wide tracking ("Track on new maps", "Stop tracking everywhere"), add another character via OAuth, open Account settings, or sign out.
**File:** `src/components/chrome/CharacterPanel.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| active | `{ id: string; name: string }` | yes | The session's identity character (account main); drives the trigger chip |
| characters | `PanelCharacter[]` | yes | All characters on the account (`id`, `name`, `status`, `authzLevel`) |
| mainCharacterId | `string \| null` | yes | The account's main — rendered as a "main" tag and forwarded to Account settings |
| travelAnimation | boolean | yes | The account's connection-travel-animation toggle, forwarded to Account settings |
| routeAllowZarzakh | boolean | yes | The account's allow-routing-through-Zarzakh toggle, forwarded to Account settings |
| signatureIndicators | SignatureIndicatorAccountSettings | yes | The account's signature-indicator settings, forwarded to Account settings |
| soundPrefs | SoundPrefs | yes | The account's sound preferences, forwarded to Account settings |

### Renders
A trigger button (active character's portrait + name) opening a right-anchored Sheet: a "Stop tracking all characters everywhere…" button, then one row per character (portrait, name, a muted sub-line with how many maps it is tracked on and a note when "Track on new maps" is off, a per-map tracking checkbox **when on a map**, and a trailing overflow menu), then "Add character", "Account settings", and "Sign out". On a map the description names the map; off-map it says per-map choices are made on a map and these controls apply everywhere. Also renders the (initially closed) `StopTrackingDialog` and `AccountSettingsDialog`.

### Behaviour & Interactions
- `currentMapId` is derived from the `/map/[[...slug]]` route via `useParams()` (first numeric slug segment), or `null` when not on a map (e.g. `/maps`, admin pages).
- **Account read (on and off map):** when the Sheet opens, an effect fetches `getAccountTrackingAction()` into `account`. Sub-lines, row menus and the all-characters button wait for it (menus disabled until loaded).
- **On a map:** when the Sheet opens, a second effect lazy-fetches `getMapTrackingAction(currentMapId)` → `{ mapName, trackedIds }`, seeds `tracking` (checked iff the id is in `trackedIds`) and `mapName`, and records `loadedMapId = currentMapId`. The checkbox gate `loaded` is **derived** (`loadedMapId === currentMapId`), so it re-gates automatically when the map changes while the Sheet stays open. Each **active** row shows a checkbox bound to `tracking[id]`, disabled until `loaded` (and while `pending`). Toggling flips local state optimistically and calls `setCharacterTrackingAction(id, currentMapId, next)` in `useTransition`, reverting on `{ ok: false }` with a `sonner` toast; on success it re-fetches the account read so the sub-line count follows.
- Each row's `<label>` covers only the portrait, name and checkbox, so clicking the menu trigger never toggles the checkbox.
- **Row menu** (every character, kicked/banned included): a "Track on new maps" checkbox item calling `setAutoTrackNewMapsAction`, updated optimistically, with a toast on failure; either outcome re-fetches the account read, so the item settles on the server's value; and "Stop tracking everywhere…", disabled when the character is tracked on no map (`maps.length + otherMapCount === 0`).
- **Stop dialog:** the per-character item opens `StopTrackingDialog` with that one character; the all-characters button (disabled when no character is tracked anywhere) opens it with every character from the account read. The dialog's targets are snapshotted when it opens. After the stop action returns (a failure may be a partial stop) both reads re-fetch, so on a map the per-map checkboxes clear as well.
- Opening/closing the Sheet (`handleOpenChange`) resets `loadedMapId` and `account`, so a reopen always waits for fresh fetches rather than flashing the prior state, and closes the stop dialog, so it never reappears with stale targets.
- Non-`active` (kicked/banned) characters show their status label instead of a checkbox and are dimmed.
- The account's main is tagged "main" inline.
- "Add character" / "Sign out" are `<form>`s posting `addCharacterAction` / `signOutAction` (both redirect). "Account settings" closes the Sheet and opens `AccountSettingsDialog`.

### Emits / Calls
- `getAccountTrackingAction()`, `getMapTrackingAction(currentMapId)`, `setCharacterTrackingAction(id, currentMapId, enabled)`, `setAutoTrackNewMapsAction(id, enabled)`, `addCharacterAction()`, `signOutAction()` from `src/app/(app)/actions/character.ts`.

### Depends On
- `Sheet`, `Avatar`, `Button`, `Menu` UI primitives; `sonner` toast; `useParams` (next/navigation).
- `StopTrackingDialog` — confirmation for both stop actions (calls `stopTrackingEverywhereAction`).
- `AccountSettingsDialog` — main-character + delete-account surface.

### Local State
- `open: boolean` — Sheet visibility.
- `settingsOpen: boolean` — Account settings dialog visibility.
- `tracking: Record<string, boolean>` — per-map tracking selection, lazy-loaded on open.
- `mapName: string | null` — the open map's display name for the description.
- `loadedMapId: string | null` — the map id the current `tracking` selection was fetched for; `loaded` (gate) is derived as `loadedMapId === currentMapId`.
- `account: Record<string, AccountCharacterTracking> | null` — account-wide tracking per character id; null until fetched.
- `accountVersion`, `mapVersion: number` — bumped to re-run the respective fetch effect.
- `stopScope: { targets, all }`, `stopOpen: boolean` — the stop dialog's snapshotted targets and visibility.
- `pending` — transition state for an in-flight toggle.

### Notes
- Portrait URLs are built inline against `images.evetech.net`.
- Used by both the app header (`AppHeader`) and the admin header (`(admin)/admin/layout.tsx`).
