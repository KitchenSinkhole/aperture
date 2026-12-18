## AddSystemDialog

**Purpose:** Search the EVE universe by name and place a solar system on the map manually — without a tracked character jumping a wormhole into it.
**File:** `src/components/map/AddSystemDialog.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| open | boolean | yes | Controlled open state. |
| onOpenChange | (open: boolean) => void | yes | Open/close callback. |
| mapId | string | yes | `ap_map.id` (digits); used in the search URL. |
| existingSystemIds | Set<number> | yes | EVE solar-system ids already visible on the map; flagged "on map" in search results and never offered as a current-location or neighbour suggestion. |
| onAdd | (systemId: number) => void | yes | Called with the chosen EVE solar-system id. The parent (`MapCanvas`) owns the POST + placement position. |

### Renders
A modal dialog with a search `Input` (magnifier icon, spinner while loading) over a scrollable results list. Each row shows system name, region / constellation, and the security label coloured by space type (`systemSecurityColor`), plus an "on map" hint when already placed. While the search box is empty and suggestions are available, the list is replaced by up to two sections: a "Current Location" heading over a single bordered, button-styled row (map-pin icon) for the active character's current system, and a "Neighbouring Systems" heading over a scrollable list of its stargate neighbours. With no suggestions the type-to-search hint shows. Every row uses a pointer cursor.

### Behaviour & Interactions
- **Suggestions:** on open, the active character's system (`useMapActiveChar`) is resolved with `fetchSystemNeighbourhood`. While the query is under 2 chars the dialog offers that system and its gate neighbours, omitting any in `existingSystemIds` — so the neighbours still show when the current system itself is already on the map. Gateless systems (W-space, Thera) have no neighbours section. Nothing shows when no character is located, when the SDE doesn't know the system, or until the lookup resolves, and a result for a system the character has since left is ignored. Typing a query replaces the suggestions with search results.
- Search is debounced 200ms; queries under 2 chars short-circuit to empty without a round trip.
- A `requestSeq` ref drops out-of-order responses so a slow earlier query can't overwrite a newer one.
- Keyboard: ArrowUp/ArrowDown move the active row (wrapping) across whichever rows are showing — the current-location card first, then the neighbours — and Enter adds the active row, so Enter on open adds the current system. Mouse hover also sets the active row.
- Selecting a row calls `onAdd(systemId)` then closes the dialog. Re-adding a system already on the map is allowed (the server upsert flips it back to `visible`); the row is just flagged.
- All state (query, results, active index) resets when the dialog closes.

### Emits / Calls
- `searchSystemsOnServer({ mapId, query })` — debounced read fetch.
- `fetchSystemNeighbourhood({ mapId, systemId })` — on open and whenever the active character's system changes while open.
- `onAdd(systemId)` — on selection.

### Depends On
- `@/components/ui/dialog`, `@/components/ui/input`
- `systemSecurityColor` (`./styling`)
- `searchSystemsOnServer`, `fetchSystemNeighbourhood` (`@/lib/map/client`)
- `useMapActiveChar` (`./MapActiveCharContext`) — must be mounted inside `MapActiveCharProvider`.
- `SystemSearchResult`, `SystemNeighbourhood` (`@/types`)

### Local State
- `query: string` — search box value.
- `results: SystemSearchResult[]` — latest search hits.
- `loading: boolean` — request in flight.
- `activeIndex: number` — keyboard/hover highlighted row.
- `here: SystemNeighbourhood | null` — the resolved current system + neighbours; used only while its system id still matches the active character's.
