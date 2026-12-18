## RouteWaypointMenu

**Purpose:** The Routes-panel menus that send systems to a character's in-game autopilot route: `RouteDestinationMenu` for a destination name and `RouteWaypointMenu` for a route marker.
**File:** `src/components/sidebar/RouteWaypointMenu.tsx`

### Props — RouteDestinationMenu

| Prop | Type | Required | Description |
|---|---|---|---|
| destinationId | number | yes | EVE solar-system id of the route's destination |
| pathWaypointsFor | (pilotSystemId: number) => number[] | yes | The EVE solar-system ids, in travel order, that "Set path waypoints" sends a pilot in `pilotSystemId` |
| pathDisabled | boolean | yes | Disables "Set path waypoints" |
| label | string | yes | Destination name used in the success toast |
| trigger | React.ReactElement | yes | The element rendered as the menu trigger; must forward props and ref to a button |
| children | React.ReactNode | yes | Trigger content |

### Props — RouteWaypointMenu

| Prop | Type | Required | Description |
|---|---|---|---|
| destinationId | number | yes | EVE solar-system id the marker stands for |
| label | string | yes | System name used in the success toast |
| trigger | React.ReactElement | yes | The element rendered as the menu trigger; must forward props and ref to a button |

### Renders
The trigger element, plus a menu on open. Character lists show "All characters" and a separator when two or more characters are located, then one entry per character with the active one bold.

- `RouteDestinationMenu`: "Set path waypoints" and "Set destination". With two or more located characters each opens a submenu holding the character list; with one, each acts on that character directly; with none, both are disabled above a "No located characters" entry.
- `RouteWaypointMenu`: "Set destination". With two or more located characters it opens a submenu holding the character list; with one, it acts on that character directly; with none, it is disabled above a "No located characters" entry.

### Behaviour & Interactions
- Every send replaces the character's in-game route.
- One send runs at a time per menu: its entries are disabled until it resolves, while the trigger stays focusable.
- A single-character success toasts the label (with the waypoint count when there is more than one); "All characters" toasts a count summary naming the destination or the path waypoints. Errors are toasted by `requestJson`.

### Emits / Calls
- `setWaypointsOnServer({ characterId, destinationIds })` — once per targeted character, each with its own list
- `useMapActiveChar()` — reads `activeCharId` (the bold entry) and `locatedChars`

### Depends On
- `applyWaypointFanOutResult` — `@/components/map/SetDestinationItem`
- `Menu`, `MenuTrigger`, `MenuContent`, `MenuItem`, `MenuSeparator`, `MenuSubmenu`, `MenuSubmenuTrigger`, `MenuSubmenuContent` — `@/components/ui/menu`
