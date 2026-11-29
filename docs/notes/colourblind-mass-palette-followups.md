# Colourblind mass palette: review follow-ups

Open findings from the code review of PR #302 (`feat/colourblind-mass-colours-dev`), the opt-in colourblind palette for wormhole mass colours. None of them were fixed in that PR.

## Important

**Fresh wormholes look the same as jump bridges to deuteranopes.** `src/components/map/styling.ts:134`

The colourblind fresh colour `#3d8bfd` and the jump-bridge scope colour `#a855f7` (line 143) both come out at roughly rgb(25-31, 128-133, 243-250) under the Machado 2009 deuteranopia simulation. The ΔE table in the PR only compared the three mass states with each other, not with `SCOPE_COLORS`. On a k-space chain with a fresh hole next to a bridge, a deuteranope sees two identical blue lines.

Fix: pick a fresh colour that stays distinct from every scope colour under both deuteranopia and protanopia, or change the jump-bridge colour when the colourblind palette is on. Rerun the ΔE check against `SCOPE_COLORS` too.

## Nits

1. **Other tabs don't update.** `src/lib/massPalettePrefs.ts:47`
   The store only notifies listeners in its own tab. Unlike `mutePrefs.ts` and `connectionWatchPrefs.ts`, it has no `window` `storage` listener, so other open map tabs and spectator tabs keep the old colours until reloaded. Fix: attach a `storage` listener when the first subscriber registers. On a change to `MASS_PALETTE_KEY`, drop the cache and notify the listeners.

2. **Spectators can't turn it on.** `src/components/public/PublicConnectionEdge.tsx:140`
   The setting is stored only in browser localStorage (`aperture:mass-palette`), per browser and not per account. Spectator pages read it, but the only toggle is in the logged-in Map Settings dialog. A share-link viewer with no login always sees the standard colours. Options: add a small toggle to the spectator view, or move the preference to the account, which would need a new DB column and a mutation.

3. **The bubble marker clashes with fresh holes.** `src/components/map/styling.ts:151`
   The bubble ice blue `#9ec9f0` is documented as "held apart from the mass/scope palette", but fresh is blue in the colourblind palette. A bubbled mouth on a fresh hole becomes a light-blue ring on a blue line. Fix: check the bubble colour against the new fresh colour and adjust one of them, or update the comment if a lightness difference is judged enough.

4. **Hazard badges keep amber and red.** `src/components/map/ConnectionEdge.tsx:206`
   `connectionBadges()` (`styling.ts:217`) gives `warn` (amber) to the `S` frigate-size badge and `danger` (red) to `EXPIRED`. The solid pills render on map edges (`ConnectionEdge.tsx:208`) and spectator edges (`PublicConnectionEdge.tsx:237`). The system overlay (`SystemOverlay.tsx:651`) uses faint tinted pills, but it filters out the EOL badge, so only amber `S` appears there.
   Low priority: the pills differ by label and text colour (black on amber, white on red), so colour isn't the only cue. A help-text line saying the palette only changes connection lines is probably enough.

5. **The shared type is in the wrong file.** `src/lib/massPalettePrefs.ts:16`
   `MassPalette` is declared in the lib module and imported by `styling.ts`. Per CLAUDE.md it belongs in `src/types/index.ts`.

6. **The companion doc lists colours and rationale.** `src/components/map/styling.md:157`
   It says "`standard` is green/amber/red, `colourblind` is blue/amber/magenta" and "distinct under red-green colour blindness". The companion rules ban literal colours and rationale. Rewrite it to describe the behaviour only, e.g. "wormholes are recoloured by `massStatus` from the selected `palette` (default `standard`)".
