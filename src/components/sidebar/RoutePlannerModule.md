## RoutePlannerModule

**Purpose:** Configurable multi-hop route planner panel (routes-module) — shortest path from a picked source (active character or selected system) to each saved destination, over K-space stargates + the live wormhole chain (+ optional EVE-Scout), shown as security-coloured breadcrumbs. Replaces the old read-only hub-distance `RouteModule`.
**File:** `src/components/sidebar/RoutePlannerModule.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| mapId | string | yes | Map id for the `route-plan` + `system-search` endpoints. |
| selectedSystemId | number \| null | yes | The currently selected system on the map (EVE system ID), or null if no selection. |
| initialPrefs | RoutePrefs | yes | Server-loaded route settings; seeds local state. |
| allowZarzakh | boolean | yes | The account's Account-settings opt-in to route through Zarzakh. Never sent — the endpoint reads it server-side — but a change re-plans. |
| initialDestinations | RouteDestinationView[] | yes | Server-loaded saved destinations; seeds local list. |
| systems | MapSystemNode[] | yes | The map's live systems; drives recompute when a per-system tag changes. |
| connections | MapConnectionEdge[] | yes | The map's live connections; drives recompute when the chain changes. |
| signatures | MapSignature[] | yes | The map's live signatures; drives recompute when a connection-bound sig changes. |

### Renders
A `Card` ("Routes") with: a **controls row** with a **From** label and two toggle chips ("Active character" / "Selected system"), **Safety** select, and **Min ship** select — in a `@container` grid that stacks (1 col) when the card is narrow and spreads to one row (3 cols) at `@md`; optional **fallback prompts** when the chosen source has no system (character mode, no located chars → system search field; system mode, no selected system → "Select a system on the map"); an Avoid-reduced / Avoid-critical / Avoid-EOL / EVE-Scout toggle-chip box; and the destination list — each row a clickable name + `Nj` jump count, a remove (✕), a breadcrumb of per-hop **markers** — **circles** for wormhole (J-space) systems, **squares** for everything else (fill = system colour — K-space by its fine-grained security-status gradient, wormhole/Pochven/Abyssal by class colour) — and below it a **step disclosure** (`N steps`, chevron) that expands into a numbered list of navigational instructions for the route, alongside a **Copy** button. Each marker is a button that shows the system's `[tag]` (when set) + name + via label in a hover/focus `Tooltip` (base-ui). An inline "Add destination…" typeahead at the bottom.

### Behaviour & Interactions
- **Route source persistence** — choice between "Active character" and "Selected system" is persisted to `localStorage` under key `aperture:routes:source`; survives tab refresh.
- **Character mode source** — reads `activeCharSystemId` from `useMapActiveChar()` context; when it changes (character jumps), route recomputes without UI flicker. Fallback: when no character is located, show a `SystemSearchField` to manually pick a start system (stored in `manualSource` state); this fallback is independent of "Selected system" mode.
- **System mode source** — uses the `selectedSystemId` prop (the map's primary selection, updated every render when the user clicks a system).
- **Recompute** — debounced (300ms) `POST /api/map/[mapId]/route-plan` whenever the source, prefs, `allowZarzakh`, destinations, a connection signature (`id:scope:mass:eol:jumpMass`), a connection-bound scan sig (`connectionId:mapSystemId:sigId`, sorted), or a system tag (`systemId:tag`, sorted, untagged systems omitted) changes — the last two because the instructions name the sig flown through and call each system by its tag, both of which the server bakes into the plan; out-of-order responses are dropped via a seq ref; results stored locally.
- **Persistence** — prefs changes optimistically update local state and fire `setRoutePrefsAction` in a transition; destination add/remove optimistically update the local list and call `addRouteDestinationAction` / `removeRouteDestinationAction`.
- **Instruction steps** — `DestinationRow` derives segments from the plan via `segmentRoute` (memoized per plan) and renders each segment's `routeSegmentTokens` as an `<ol>` line through `InstructionToken`, tinting system tokens with `systemSecurityColor` (the map's own colouring) and setting sig-code tokens in mono. The disclosure is collapsed by default and tracked per destination id, so expanded state survives a route recompute. The steps and the **Copy** button appear only once a plan has segments, so an absent or unreachable plan shows just the `RouteBreadcrumb` messaging.
- **Destination name** — opens a `RouteDestinationMenu` offering "Set path waypoints" and "Set destination", with or without a computed route. "Set path waypoints" replaces a character's in-game route with each wormhole chain's entry and exit system, then the destination (`routeChainWaypoints`); a route with no chain sends just the destination. The list is built per receiving character: a chain entered straight from the source includes the source for a character who is not in it. It is disabled on the same stale condition as **Copy**, and when the plan is unreachable or never leaves the source.
- **Route markers** — clicking a breadcrumb marker opens a `RouteWaypointMenu` offering "Set destination", which makes that system a character's sole in-game destination.
- **Stale plan while recomputing** — `plans` is cleared only when there is no source or no destinations, so across the debounce and the in-flight request a destination still holds its **previous** plan: the breadcrumb and steps describe the route as it was until the response lands. **Copy** is disabled whenever a recompute is in flight or the held plan's first hop is not the current source, so the clipboard can never name an origin the pilot has already left.
- **Copy** — writes `formatRouteInstructions(segments)` to the clipboard as plain text (a `Route X -> Y` header plus one numbered step per line) and reports via a `sonner` toast.
- **External additions** — subscribes to `subscribeRouteDestinations`; a destination saved by the map context-menu "Add to routes" item is folded into the local list (deduped by `systemId`) so it appears without a reload.
- `SystemSearchField` (inline) reuses `searchSystemsOnServer` (the map `system-search` endpoint) for both the manual-source fallback and add-destination typeaheads. Its result list (`SearchResults`) is **portalled to `document.body`** and pinned under the input via the input's `getBoundingClientRect()` (re-measured on capture-phase scroll + resize) — the enclosing `Card` is `overflow-hidden`, which would otherwise clip an absolutely-positioned dropdown at the card edge.

### Emits / Calls
- `setRoutePrefsAction`, `addRouteDestinationAction`, `removeRouteDestinationAction` (`@/app/(app)/actions/routes`)
- `subscribeRouteDestinations` (`@/lib/map/routeDestinationBus`) — folds context-menu "Add to routes" additions
- `requestJson('POST', /api/map/<id>/route-plan)` → `RoutePlan[]`
- `useMapActiveChar()` — reads `activeCharSystemId` (the active character's current location from presence data)
- `searchSystemsOnServer` — system typeahead search for the manual-source fallback and add-destination fields
- `RouteDestinationMenu` / `RouteWaypointMenu` — destination-name and route-marker menus
- `systemSecurityColor` — marker/name tint (K-space security-status gradient, else class colour)
- `segmentRoute` / `routeSegmentTokens` / `formatRouteInstructions` / `routeChainWaypoints` / `routeSpaceKind` (`@/lib/map/routeSegments`) — route→instruction segmentation, chain waypoints, and the J-space test behind the circle/square marker shape

### Local State
- `routeSource: 'character' | 'system'` — toggled between active character and selected system; persisted to localStorage
- `prefs: RoutePrefs`, `destinations: RouteDestinationView[]` — seeded from props, mutated optimistically
- `manualSource: SystemSearchResult | null` — fallback manual system pick when character mode has no located character
- `plans: RoutePlan[]`, `computing: boolean` — computed routes from source to each destination
- `computeSeq: number` (ref) — sequence counter for deduping old async responses
- `expandedSteps: ReadonlySet<number>` — destination ids whose instruction list is expanded
