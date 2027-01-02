# Roll-off Highlight

**Goal:** While a wormhole is marked as rolling, the map shows which systems will be cut off from Home (#67).
**References:** CLAUDE.md (code style), `src/lib/map/subchainGraph.md`.

**Key design decisions (agreed up front):**

- **The trigger is the existing Rolling flag** (`isRolling`) on a connection. Critical mass alone does not count: a critical hole is often left open on purpose.
- **Cut off means cut off from the map's Home.** A system is marked when it can reach Home now and no longer could with every rolling connection removed. A system with another way home, through any kind of connection, stays unmarked. Systems already disconnected from Home stay unmarked.
- **Several rolling holes count together**, since rolling both sides of a loop cuts it off even though rolling either one would not.
- **Without a Home nothing is marked.** Deleting a branch can ask which side to keep because it is a single action. This highlight is on for everyone at once, so there is nobody to ask. The rolling badge's tooltip says that setting a Home enables it.
- **Nothing is stored or sent.** Each client works it out from the systems and connections it already has, so it follows live changes without an event of its own.
- **The mark is a glow and a "ROLL" label**, so it does not depend on colour alone. The glow is drawn by `SystemNode` itself, as the rally point's is, so a kill or ping glow cannot clear it.

**Non-goals:** public share pages, warning pilots by sound or Discord, estimating when the hole will collapse.

## Stage 1 — Work out what gets cut off
**Mode:** Execute
**Status:** done — 4ed7fc4d
**Goal:** A pure function returns the systems that rolling the marked connections would cut off from Home.
**References:** `src/lib/map/subchainGraph.md`
**Touches:** `src/lib/map/subchainGraph.ts` (+ `.md`), `tests/unit/subchain-graph.test.ts`
It also gives the systems for a single rolling connection, for that connection's tooltip.
**Done when:** unit tests cover: a simple branch; a loop with another way home; two rolling holes that only together cut a loop; a rolling hole already beyond another one; a system that was disconnected before; no Home; no rolling connection. CI green.

## Stage 2 — Show it on the map
**Mode:** Execute
**Status:** done — 944d4ada
**Goal:** Systems about to be cut off are marked on the map, and the rolling badge says how much is at stake.
**References:** `src/components/map/SystemNode.md`, `src/components/map/ConnectionEdge.md`, `src/components/map/MapCanvas.md`, `src/components/map/MapUnderglowContext.md`, `src/components/map/underglowPresets.md`, `src/components/map/MapPresenceContext.md`, `src/lib/map/subchainGraph.md`
**Touches:** new `src/components/map/RollOffContext.tsx` (+ `.md`), `src/components/map/MapCanvas.tsx`, `src/components/map/SystemNode.tsx`, `src/components/map/ConnectionEdge.tsx`, `src/components/map/underglowPresets.ts` (+ companions), tests
The set reaches nodes through a small per-node subscription, as underglow does, so marking a hole re-renders only the systems it affects. The rolling badge's tooltip keeps its "do not jump" warning and adds, for example, "Cuts off 4 systems, 2 pilots in them". Pilots come from the presence the viewer may already see, so Blackout hides them here too: while it does, the tooltip leaves the pilot count out.
Both come from one `computeRollOff` call (`src/lib/map/subchainGraph.md`): `cutOff` is the set to mark, `byConnection` the set for each rolling badge's tooltip. A badge's own set can be empty while systems are marked, when two rolling sides of a loop cut it off only together; the tooltip then adds no "Cuts off" line rather than claiming zero.
**Done when:** component tests cover: ticking and clearing Rolling adds and removes the marks; a new connection that gives another way home removes them; the tooltip with and without pilots, during Blackout, without a Home, and for a hole that cuts nothing off on its own; a rally glow and the mark showing together. CI green.

## Manual verification
_(worked by the user once, after the run — the plan is not complete until it passes)_
- **Stage 2:** with two browser tabs on one map, ticking Rolling in one marks the branch in both.
- **Stage 2:** with the same two tabs, changing the Home in one moves the Home marker and the marks in the other, without a reload.
- **Stage 2:** the glow can be told apart from the rally, ping and kill glows, and the "ROLL" label does not cover other badges.

## Notes
_(appended by executing sessions — non-obvious findings only)_

- **Stage 2:** `RollOffProvider` wraps only `ReactFlow`, not the whole `MapCanvas` tree as the other map providers do. Nothing outside the canvas reads it, and it keeps the re-indented block small for other branches that touch `MapCanvas.tsx`.
