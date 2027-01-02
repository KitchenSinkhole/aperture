## heatmap-layer.test.tsx

**Purpose:** Tests `HeatmapLayer` (`src/components/map/HeatmapLayer.tsx`) mounted in a real `ReactFlow`.
**File:** `tests/unit/heatmap-layer.test.tsx`

### Covers
- Zones render in the viewport portal and follow a moving node.
- Moving a system without heat does not recompute the zones.
- The field is sampled coarsely only while a system with heat is dragged.
- Site heatmaps draw only for their own signature group.
- The kill heatmap draws from the fetched kills, and a burst of live kill notifications for the map causes one refetch.
- The latest-kill heatmap asks for each system's newest kill and burns hottest for a fresh one.
- The ISK heatmap draws from each system's total, and none of it stays when another kill heatmap is picked.
- The danger heatmap asks for the gangs, and marks a possible camp with its number of pilots: the mark sits centred below its card and follows its system, takes no pointer events, shows for no other heatmap or for a gang away from gates, and goes once the last kill on the gate is over 30 minutes old while the heat stays. The layer is fed by `useDanger`, as on the canvas.
- The hunting heatmap draws from the scores it is given, and only for systems that have one.
- Zones disappear when the system's signatures no longer need attention.
