## hunting.test.ts

**Purpose:** Unit tests for `scoreHunting` (`src/lib/map/hunting.ts`) over a small gate graph.
**File:** `tests/unit/hunting.test.ts`

### Covers
- A nearer target outweighs an equal one further away; one at five jumps counts, one at six does not; the exit's own kills count in full.
- Highsec is travelled through and never counted, also when the exit itself is highsec.
- A target near two exits counts for both, with each exit's own distance.
- The three best targets are named, while the score holds all of them.
