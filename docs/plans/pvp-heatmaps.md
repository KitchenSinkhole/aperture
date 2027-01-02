# PvP Heatmaps

**Goal:** Four new map heatmaps that tell a pilot where to fight and where not to fly: ISK destroyed, Danger, Hunting grounds and Prime time.
**References:** CLAUDE.md (database, background jobs, config, code style), `src/lib/map/heatmap.md`, `src/components/map/HeatmapLayer.md`, `src/components/map/HeatmapControl.md`.

**Background:** v1.4.0 shipped five heatmaps (`HeatmapKind`). One shows at a time, chosen in `HeatmapControl`; `HeatmapLayer` turns "heat per `ap_map_system.id`" into zones. A new heatmap is a kind, an entry in `HEATMAPS`, a pure scoring function and, where the map's own data is not enough, a read route. The layer and the zone drawing stay as they are.

The issue that started this, #327 (gas and ore by ISK value), is **not** part of this plan.

**Key design decisions (agreed up front):**

- **The existing kill heatmaps stay.** The new kinds are `iskDestroyed`, `danger`, `hunting` and `primeTime`. The menu keeps "Activity" (`kills`, `latestKills`, `iskDestroyed`) and gains "PvP" (`danger`, `hunting`, `primeTime`).
- **ISK destroyed** covers the last 24 hours, on a logarithmic scale from 10M to 10B ISK. Kills with no value are ignored.
- **Danger scores gangs, not kills.** Kills in one system that share player attackers belong to one gang. A gang's heat comes from its number of distinct pilots and how recently it last killed; a system takes its hottest gang, so ten kills by one pilot never outrank a fleet. Kills with no player attacker are ignored, and so are gangs of which more than half of the pilots are on the viewer's own side, meaning their corporation or alliance. One or two own pilots on an enemy gang's kills are usually friendly fire, so they do not hide it, and own pilots never join kills into one gang, which would tie that gang to their own fleet. An NPC corporation never counts as the viewer's own: sharing one does not make pilots allies. A viewer in an NPC corporation can therefore see their own gang as a danger.
- **A camp is on a stargate; anything else is just a gang.** "Camp?" marks a gang with at least two kills within 100 km of the same stargate, the first and last of them five or more minutes apart and the last within 30 minutes. Kills away from that gate do not count towards it, and the number shown is the distinct pilots on the kills at the gate. The rule about the viewer's own side comes first. A gang away from gates heats its system as usual and gets no label, and so does every gang where a position is missing: in a wormhole system, on a kill without one, or before the gate positions are imported. It is worded as a guess, because a long fight on a gate looks the same.
- **Every heatmap's key has a soft translucent backing,** because its text cannot be read straight over system cards. It lets the pointer through to the map like the rest of the key.
- **Hunting grounds** scores each k-space system on the map by NPC kills in the newest hour of `ap_system_stats`, over every system within 5 gate jumps, nearer ones counting more. Highsec systems are travelled through but never counted as prey: mission running there is not huntable. J-space systems never get heat, since the game publishes no hourly activity for them.
- **Prime time uses zKillboard's weekly grid everywhere**, k-space included, so it works from the first day on a new install and has one code path. `ap_system_stats` is not used for it.
  - K-space systems use the system's own grid.
  - J-space systems use the summed grids of the corporations that own structures there, as recorded in structure intel. With no usable owner grid they fall back to the system's own.
  - **Which owners count depends on the viewer.** Structure intel is scoped, so the read route resolves owners through `structuresForSystems` for that viewer. A corporation from intel they cannot read must not show in any name, heat or flag.
- **Viewers never cause a zKillboard request.** A background job fills a cache table; routes only read it.
- **Prime time heat is relative to the source's own peak**, with a minimum number of kills. Below it a system has no heat and is counted as "not enough data", because unknown must not read as quiet.
- **One fight must not look like a habit.** Counts are compressed (logarithm) before smoothing over neighbouring hours and blending with the hour's all-week average.
- **All times are EVE time.**

**Non-goals:** following a gang across systems, alerts or Discord posts, heatmaps on public share pages, prime time by alliance, any new realtime task name.

## Stage 1 — ISK destroyed
**Mode:** Execute
**Status:** done — 5250d071
**Goal:** The map can shade systems by ISK destroyed in the last 24 hours.
**References:** `src/lib/map/killHeat.md`, `src/lib/map/recentKills.md`, `src/components/map/useRecentKills.md`, `src/app/api/map/[mapId]/recent-kills/route.md`, `src/db/schema/universe/killmail.md`
**Touches:** `src/types/index.ts` (`HeatmapKind`, `MapKillView`, the per-system value row), `src/lib/map/recentKills.ts` (sum of `total_value` per visible system, in SQL), `src/lib/map/killHeat.ts`, `src/lib/map/heatmap.ts`, `src/app/api/map/[mapId]/recent-kills/route.ts` (`view=value`), `src/components/map/useRecentKills.ts`, `src/components/map/HeatmapLayer.tsx`, `src/components/map/HeatmapControl.tsx` (+ companions)
The hook and the layer are written for two kill views that share one row shape. Generalise them just enough that Stage 3 can add a view with its own row shape.
**Done when:** unit tests cover the scale's ends, its middle, a system with no valued kill, and the route's new view; the DB test `recent-map-kills` covers the 24-hour edge, a null value and a hidden system; the existing heatmap tests pass. CI green.

## Stage 2 — Gangs behind recent kills
**Mode:** Execute
**Status:** done — 42058bef
**Goal:** The server can report the gangs active in a map's systems.
**References:** `src/lib/map/recentKills.md`, `src/app/api/map/[mapId]/recent-kills/route.md`, `src/lib/esi/decoders/killmail.md`, `src/lib/session.md`
**Touches:** new `src/lib/map/gangs.ts` (+ `.md`; pure: kills with attackers in, `{ systemId, pilots, kills, firstAt, lastAt }` per gang out), `src/lib/map/recentKills.ts`, `src/app/api/map/[mapId]/recent-kills/route.ts` (`view=gangs`), `src/types/index.ts` (+ companions), tests
Kills of the last two hours count. The cached killmail body holds attackers as unknown values, so they are decoded at this boundary, and an unreadable attacker is skipped rather than failing the kill. The answer names no pilot or corporation.
**Done when:** unit tests cover: two kills sharing pilots are one gang; two kills sharing none are two; grouping does not depend on the order of the kills; a kill by NPCs alone gives none; a gang mostly of the viewer's corporation or alliance is left out; one with fewer own pilots, or exactly half, is kept; a friendly-fire pilot does not tie an enemy gang to their own fleet; a shared NPC corporation does not count as the viewer's own; a malformed attacker is skipped. CI green.

## Stage 3 — Danger on the map
**Mode:** Execute
**Status:** done — 73035bf3
**Goal:** The Danger heatmap shows where gangs are, with a mark on a possible camp.
**References:** `src/lib/map/gangs.md`, `src/lib/map/killHeat.md`, `src/components/map/useRecentKills.md`
**Touches:** new `src/lib/map/dangerHeat.ts` (+ `.md`; heat and the camp rule, both against a given `nowMs`), `src/lib/map/heatmap.ts`, `src/components/map/HeatmapLayer.tsx`, `src/components/map/HeatmapControl.tsx`, `src/types/index.ts` (+ companions), tests
_Stage 12 replaces the camp rule built here, which took any two kills of a gang for a camp wherever they happened._
The camp mark is a small label centred under the system reading "Camp?", with the number of pilots. The heat layer draws it, only while Danger shows, and it takes no pointer events. `SystemNode` is not changed.
**Done when:** unit tests cover: a fresh 15-pilot gang is hotter than a fresh solo kill; heat falls with age and ends with the window; ten kills by one pilot stay below one kill by a fleet; each edge of the camp rule; the label shows for a camp and disappears once the last kill is over 30 minutes old. CI green.

## Stage 4 — Hunting scores
**Mode:** Execute
**Status:** done — b3aadcb2
**Goal:** The server can score the k-space systems of a map by huntable activity nearby.
**References:** `src/lib/map/gateGraph.md`, `src/lib/map/stats.md`, `src/lib/jobs/tasks/systemStatsRefresh.md`, `src/lib/userApi/cache.md` (in-process cache precedent)
**Touches:** new `src/lib/map/hunting.ts` (+ `.md`), new `src/app/api/map/[mapId]/hunting/route.ts` (+ `.md`, gated by `requireMapView`), `src/types/index.ts`, tests
The answer holds, per k-space system on the map, its score and its best nearby targets (system, jumps, NPC kills), plus the hour the data is for. Data older than three hours gives no scores. The gate graph and the newest hour are shared by all maps, so they are loaded once per new hour and kept in process.
**Done when:** unit tests over a small graph cover: a nearer target outweighs an equal one further away; a target beyond 5 jumps does not count; highsec is passed through but not counted; a target near two exits counts for both; a DB test covers the newest hour, stale data and a J-space system. CI green.

## Stage 5 — Hunting grounds on the map
**Mode:** Execute
**Status:** done — 79b5b8b9
**Goal:** The Hunting grounds heatmap shows which exits to roam from, and names the best targets.
**References:** `src/lib/map/hunting.md`, `src/app/api/map/[mapId]/hunting/route.md`, `src/components/map/useRecentKills.md` (fetching precedent)
**Touches:** new `src/lib/map/huntingHeat.ts` (+ `.md`), new `src/components/map/useHunting.ts` (+ `.md`), `src/lib/map/heatmap.ts`, `src/components/map/HeatmapLayer.tsx`, `src/components/map/HeatmapControl.tsx`, `src/components/map/MapCanvas.tsx` (+ companions), tests
`HeatmapControl` sits outside `ReactFlow` and is given only the choice, so `MapCanvas` has to hand the key its data. The layer and the key share one fetch.
Under the scale, the key lists up to three targets for the whole map under the title "Best targets", each with its exit, jumps and NPC kills, and the time of the data. Full heat is set near the 90th percentile of real scores, measured with a query in this stage.
Rank the key's targets by the `score` each one carries, not by raw NPC kills. Each system is answered with only its three best by `score`, and only under that order are the map's best three sure to be there, each at its nearest exit.
`hour: null` means no recent data; an `hour` with no systems means no k-space system on the map.
**Done when:** unit tests cover the scale, the target list (including one target near two exits, listed once at its nearer exit), and the empty states: no k-space system on the map, and no recent data. CI green.

## Stage 6 — Store zKillboard's weekly activity
**Mode:** Execute
**Status:** done — 84decba8
**Goal:** A system's or corporation's weekly activity grid can be fetched, decoded and stored.
**References:** `src/lib/integrations/zkb.md`, `src/db/schema/universe/killmail.md`; see "zKillboard activity format" in Notes
**Touches:** new `src/db/schema/universe/activity_grid.ts` (+ `.md`) and the schema index, migration via `pnpm db:generate` plus a hand-written `.rollback.sql`, `src/lib/integrations/zkb.ts` (+ `.md`), new `src/lib/map/activityGrid.ts` (+ `.md`; the grid type and its pure helpers), tests
`universe_activity_grid`: `entity_type` (`pgEnum`: `system`, `corporation`) and `entity_id` as the primary key, `hours` (`integer[]` of 168, Sunday 00:00 EVE first, null when zKillboard has no grid), `fetched_at`. A missing grid is stored, so it is not asked for again at once.
**Done when:** decoder tests cover a day as an array, a day as a sparse object, a missing day, a missing `activity`, an error body sent with status 200, and a rate-limit response; the migration applies and rolls back on the dev database; a stored grid reads back unchanged. CI green.

## Stage 7 — Keep the grids fresh
**Mode:** Execute
**Status:** done — 16cbd0a7
**Goal:** A background job keeps the grids of every system in use up to date, gently.
**References:** `src/lib/jobs/registry.md`, `src/lib/jobs/tasks/killmailCleanup.md` (task shape), `src/lib/map/activityGrid.md`, `src/lib/integrations/zkb.md`, `src/db/schema/universe/activity_grid.md`; memory: modules the job runner reaches must not import `server-only`
**Touches:** new `src/lib/jobs/tasks/activityGridRefresh.ts` (+ `.md`), `src/lib/jobs/registry.ts`, `aperture.config.ts` (+ companions), a DB test
In use means: visible systems on maps that are not deleted, and the owner corporations of structures in their J-space systems. Every 5 minutes the job takes the entities never fetched, then the oldest over 24 hours, at most 60 per run and one request per second. A rate limit (`ZkbRateLimitError`) ends the run; other failures skip the entity. Null from `weeklyActivity` is an answer, not a failure, and is stored like a grid. Rows not in use and older than 30 days are deleted. `maxAttempts: 1`, since the next run supersedes a failed one.
**Done when:** DB tests with a stubbed fetch cover: never-fetched before stale; fresh ones skipped; the cap; a rate limit stops the run and keeps what was stored; one failing entity does not stop the others; cleanup spares rows in use. CI green.

## Stage 8 — Prime time scores
**Mode:** Execute
**Status:** done — 941e4f0d
**Goal:** A viewer can get the weekly activity of each system on a map, from the right source.
**References:** `src/lib/map/activityGrid.md`, `src/db/schema/universe/activity_grid.md`, `src/lib/structures/read.md`, `src/lib/structures/guard.md`
**Touches:** new `src/lib/map/primeTime.ts` (+ `.md`; server read), new `src/lib/map/primeTimeHeat.ts` (+ `.md`; pure: smoothing, heat for a weekday and hour, busiest hours), new `src/app/api/map/[mapId]/prime-time/route.ts` (+ `.md`), `src/types/index.ts`, tests
Per system the answer holds the grid, its source (the system, or corporations by name) and whether there is enough data. A system whose grid has not been fetched yet (no row, as opposed to a row with null `hours`) is told apart from one with too little data, which Stage 10 needs: a newly mapped system waits at least for the next run of `activity-grid-refresh`. It sends grids rather than heat, so the time slider needs no request.
**Done when:** unit tests cover: one burst of 13 kills in one hour does not outrank a modest count spread over that hour on five weekdays; smoothing wraps from Saturday 23:00 to Sunday 00:00; too few kills gives no heat; busiest hours can span midnight. DB tests cover: two owners are summed; fallback to the system's own grid; **an owner from a structure the viewer cannot read changes nothing in the answer**. CI green.

## Stage 9 — Prime time on the map
**Mode:** Execute
**Status:** done — 97df99d5
**Goal:** The Prime time heatmap shows what is usually active now, or at a chosen weekday and hour.
**References:** `src/lib/map/primeTimeHeat.md`, `src/app/api/map/[mapId]/prime-time/route.md`
**Touches:** new `src/components/map/usePrimeTime.ts` (+ `.md`), new `src/components/map/PrimeTimePicker.tsx` (+ `.md`), `src/lib/map/heatmap.ts`, `src/components/map/HeatmapLayer.tsx`, `src/components/map/HeatmapControl.tsx`, `src/components/map/MapCanvas.tsx`, `src/types/index.ts` (`HeatmapKind`) (+ companions), tests
`HeatmapKey` already takes children for what goes under its scale, and `useHunting` is the model for a fetch that `MapCanvas` shares between the layer and the key.
The picker sits in the key: weekday, an hour slider in EVE time, and "Now", which follows the clock. It starts at "Now" and is not remembered. The key also says how many systems lack data, and that quiet does not mean safe.
Count the systems without data by `status`: every row that is not `ready`. Do not count systems missing from `computePrimeTimeHeat`, since a quiet system is missing there too.
**Done when:** component tests cover: "Now" moves on with the hour; a chosen time stays put; moving the slider makes no request and does not pan the map; the keyboard can operate it; the count of systems without data. CI green.

## Stage 10 — A system's week in the killboard panel
**Mode:** Execute
**Status:** done — b667ebd7
**Goal:** The System Killboard panel shows the selected system's usual week.
**References:** `src/components/sidebar/SystemKillboardModule.md`, `src/lib/map/primeTimeHeat.md`, `src/components/map/usePrimeTime.md`
**Touches:** new `src/components/sidebar/ActivityWeek.tsx` (+ `.md`), `src/components/sidebar/SystemKillboardModule.tsx` (+ `.md`), `src/components/map/MapCanvas.tsx`, `src/components/map/usePrimeTime.ts` (+ `.md`), tests
A compact grid of seven days by 24 hours in one hue, the current hour outlined, and a line such as "Usually busiest 18:00 to 22:00 EVE" (`busiestHours`). Cells are shaded by `weeklyHeat`. It names its source ("Based on kills by <corporation>", where a system can have several, or "in this system") and "last 90 days or so". With too little data it says so in place of the grid. It works whichever heatmap is showing.
The week comes from `/api/map/[mapId]/prime-time`, which answers for a whole map, and the panel is given only its system. `MapCanvas` renders the panel, so it can hand over the selected system's row from the `usePrimeTime` it already holds, which then has to fetch while the panel is open too. Its null means no answer yet, and a system added a moment ago can have no row in an answer. Leave `usePrimeTimeChoice` tied to the heatmap alone: turning it off is what sends the picker back to "Now". The panel's current hour is the clock's, not the picker's; the hour clock in `usePrimeTime.ts` is not exported yet.
**Done when:** component tests cover a full grid, both sources, too little data, a system not fetched yet, and a text alternative for screen readers. CI green.

## Stage 11 — Where the stargates are
**Mode:** Execute
**Status:** done — da29f922
**Goal:** The database knows where in its system each stargate stands.
**References:** `src/db/schema/universe/geography.md`, `src/lib/sde/ingest.md`, `src/lib/sde/decoders.md`, `src/lib/jobs/tasks/sdeRefresh.md`, `README.md` (static data)
**Touches:** `src/db/schema/universe/geography.ts`, migration `0083` with its rollback, `src/lib/sde/decoders.ts`, `src/lib/sde/ingest.ts`, `src/lib/jobs/tasks/sdeRefresh.ts` (+ companions), `README.md`, tests
Nullable `x`, `y` and `z` on `universe_stargate_edge`, in metres like a killmail's position. A row there already is one gate: no system has two gates to the same destination. The gate's own id is not stored, since nothing would read it. Everything that reads the table for routes selects only its two system ids and stays as it is.
`sde-refresh` does nothing while the build is current, so an upgraded database would wait for FC's next build to get its positions. When the table has gates and none has a position, the daily refresh therefore loads the current build again. Positions are written last and all at once, so a run that was cut short is not taken for a finished one.
**Done when:** unit tests cover a gate with and without a position in the archive; DB tests cover that the refresh loads an unchanged build again only while no gate has a position, that it leaves an empty table alone, and that an ingested database has a position for every gate; the migration runs up, down and up again on the separate database; a real ingest over the existing gates gives every one a position; the route and gate tests pass. CI green.

## Stage 12 — Camps on gates
**Mode:** Execute
**Status:** done — f31b17ea
**Goal:** "Camp?" shows only for a gang that kills at a stargate.
**References:** `src/lib/map/gangs.md`, `src/lib/map/dangerHeat.md`, `src/lib/map/recentKills.md`, `src/components/map/useRecentKills.md`, `src/components/map/useHunting.md`, `src/components/map/HeatmapLayer.md`, `src/components/map/HeatmapControl.md`
**Touches:** `src/lib/map/gangs.ts` (the camps of each gang, from kills, viewer and gates), `src/lib/map/recentKills.ts`, `src/lib/map/dangerHeat.ts`, `src/types/index.ts`, `src/components/map/useRecentKills.ts`, new `useDanger.ts`, `HeatmapLayer.tsx`, `HeatmapControl.tsx`, `MapCanvas.tsx` (+ companions), tests
The distances are worked out on the server. Each gang in the answer carries its camps, each with the system its gate leads to, its pilots and its last kill, and no kill positions. The 30 minutes are checked in the browser, where time passes between two answers.
A system with several camps shows the largest on its label. The Danger key lists the map's camps under the title "Possible camps", as the Hunting grounds key lists targets: system, pilots and gate, largest first, at most five, each camp of a system on its own, and nothing at all when there are none. Label and key read the same answer against the same clock, so they cannot disagree.
**Done when:** unit tests cover each edge of the rule (100 km, five minutes, 30 minutes, two kills); kills split over two gates; one kill at a gate and one elsewhere; a kill without a readable position; no gate data; a system without gates; the pilot count; the own side rule coming first; any order of the kills; the key with no camps, several in one system and more than fit; the DB test `recent-map-kills` covers a gate camp end to end. CI green.

## Manual verification
_(worked by the user once, after the run — the plan is not complete until it passes)_
- **Stage 1:** a system with an expensive loss glows clearly hotter than one with several cheap ones.
- **Stage 3:** the "Camp?" label is readable at normal zoom and does not cover the system's badges, including with both the faction warfare and incursion badges showing and a gang of 10 or more, nor the pilot-count badge of a system placed directly below.
- **Stage 12:** a gang killing at a gate gets the label and an entry in the Danger key that names the right gate; a gang away from gates and one in a wormhole system get neither; the key with its longest list and its "Possible camps" title stays readable over cards, and without camps it ends at the scale.
- **Stage 5:** the targets named in the key match the NPC kills the in-game map shows nearby, and the list with its "Best targets" title stays readable over a busy part of the map.
- **Stage 7:** on the deployed dev instance, `activity-grid-refresh` works through all systems: in its `ap_job_run` notes `due` falls to a few per run and `failed` stays near 0, and the log has no `activity_grid.rate_limited` warning.
- **Stage 9:** dragging the hour slider reshapes the zones smoothly on a large map, and the weekdays and notes in the key stay readable over a busy part of it.
- **Stage 9:** dragging the hour slider, or pressing and dragging on a weekday, does not move the map underneath. The arrow keys change the weekday and the hour.
- **Stage 10:** the panel stays usable at its narrowest width.
- **All:** the four new colour ramps can be told apart from each other and from the existing five, also with a colour-blindness filter. The owner accepts that ISK destroyed looks close to Latest kills (blue-blind) and to Danger (red-blind): one heatmap shows at a time, and the key names it.

## Notes
_(appended by executing sessions — non-obvious findings only)_
- **zKillboard activity format**, checked 2027-01-01. `GET https://zkillboard.com/api/stats/solarSystemID/<id>/kills/` and `.../corporationID/<id>/kills/`. Without the `/kills/` ending the API answers with a redirect. `activity` is keyed by weekday (`"0"` is Sunday), plus `max` and `days`. A day is an array of 24 counts when every hour has kills, and otherwise an object holding only the hours that do. Days with no kills are absent. An alliance tested had no `activity` at all. An unknown type or id answers status 200 with `{"error": ...}`.
- **The grid is in EVE time and covers about 90 days.** Compared with the kill times of J-system 31002222: a kill 82 days old was counted in its UTC hour, and kills 92 days old were not. The exact length is zKillboard's to change.
- **Why J-space needs the owner's grid:** that system had 19 kills in its grid, 13 of them from one fight on one morning.
- **Kill history has gaps.** `universe_killmail` holds live kills only from the time a system was on an active map, plus what the killboard panel fetched. ISK destroyed and Danger therefore read low for a system that was just mapped.
- **Scale of NPC kills** on the dev database: summed over 5 jumps without highsec and without distance weighting, one hour has a median of 500 and a 90th percentile of about 2,200 (60 random k-space systems).
- **Gang sizes on the dev database** (818 cached kills cut into two-hour slices, grouped by `findGangs`): 175 gangs, of which 115 were one pilot, 42 two to five, 17 six to eleven, and one 17. About half had more than one kill.
- **Room left for colour ramps.** Danger runs gold to cream because every red or orange candidate had nearly the same middle colour as `scanNeed`, and magenta ran into `latestKills` with green-blind (deuteranopia) simulation and `gas` with red-blind (protanopia). The weakest pair left is Danger and `iskDestroyed` under red-blind simulation, whose middles stay close (OKLab distance 7 of 100, mostly lightness). The ramps of Stages 5 and 9 have to differ from the others in lightness, not only in hue.
- **Real hunting scores** (`scoreHunting` for every gated k-space system over the 23 hours on the dev database, so weighted by distance): median 159, 90th percentile about 1,360, 99th about 4,400. They differ by exit: the 90th percentile is 180 from highsec, 920 from lowsec and 1,840 from nullsec.
- **The hunting scale is a square root, not a line.** Over all gated k-space systems and 23 hours the 90th percentile is 1,357, but it moves between about 900 and 2,100 by time of day, and the median is only 158: on a linear scale half of all exits would look alike at the bottom.
- **Colour ramp kept free for Prime time:** dark indigo to violet, `[235, 60, 30]` to `[265, 60, 60]` in HSL. With Hunting grounds at mint to teal, it was among the best in a coarse search that compared middles and whole ramps in normal, red-blind and green-blind vision (nearest neighbour `gas`, OKLab distance 15 of 100 between the middles). Its hot end is the weak spot, 4.5 from the nearest existing one.
- **The `hour` of an NPC kill count is when it was fetched.** `system-stats-refresh` runs at half past and files ESI's count of the closing hour under the hour it runs in, so the kills were made up to an hour or so before the label suggests.
- **"Invalid type or id" does not mean a bad id.** zKillboard gives it, with status 200, for a corporation that exists in the game but has no statistics there (98000001, a corporation with no members, checked 2027-01-02). `weeklyActivity` therefore answers null for it, so quiet structure owners are stored and do not stay at the front of Stage 7's queue. Every other error body throws.
- **A day can probably be an array shorter than 24.** PHP writes a map as a list whenever its keys run 0, 1, 2 and so on, so a day with kills only in its first hours should arrive that way. This follows from the encoder and was not seen in an answer; the decoder accepts it.
- **After a hard kill the grids can stand still for up to 4 hours.** `activity-grid-refresh` runs under a named queue, and graphile-worker frees the queue of a worker that died without shutting down only then. The runs that pile up meanwhile are short, since each finds only what is still due.
- **Real weekly grids, checked 2027-01-02** (Jita, Tama, Thera, J173506 and two wormhole corporations): totals ran from 2,975 to 29,808 kills, except 19 in J173506. Scores kept in logarithms put half of Jita's and Tama's hours above 80% of the peak, so `weeklyHeat` turns them back into kills, which puts their median hour near 60% and 40%.
- **A plain minimum number of kills does not stop one fight.** Heat is relative to the source's own peak, so a system whose only kills are one fight of 60 would be at full heat at that hour every week. `hasEnoughKills` therefore counts at most 5 kills for each hour of the week towards its minimum of 30.
- **The all-week average has to carry most of an hour's score.** With an even blend, a burst of 13 kills still outranked 4 kills on each of five weekdays; at 70% it loses to 3.
- **A clicked slider or radio button keeps the focus,** and the map's CTRL+V scan paste ignored every `INPUT`, so picking an hour would have silently switched it off. `SignaturePasteHotkey` now lets those two types through; any other kind of input left on the canvas needs the same thought.
- **Prime time's zones need about twice the opacity of the others** (0.18 a step). At the usual 0.1 its dark indigo outer bands nearly vanish on the dark canvas; at 0.18 the outermost is about as strong as that of `latestKills`, the faintest of the rest.
- **Most open maps now ask for prime time every five minutes.** The System Killboard panel is visible by default and shares `usePrimeTime` with the heatmap, so the route is no longer called only by viewers who picked Prime time. It still only reads stored grids.
- **Stargates in the SDE, checked on build 3857798** (Stage 11): all 13,982 have a position, no system has two to the same destination, and the two closest in one system are 379 km apart. A kill can therefore be within 100 km of one gate only. The positions are the same as ESI's.
- **`docs/plans/sde-api-migration.md` reworks `sde-refresh`.** Whoever carries it out has to keep the reload for gates without positions (Stage 11), or drop it once every instance has them.
