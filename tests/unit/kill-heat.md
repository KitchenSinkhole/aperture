## kill-heat.test.ts

**Purpose:** Unit coverage for kill heat scoring.
**File:** `tests/unit/kill-heat.test.ts`

### Coverage
- `computeKillHeat` — quiet systems and kills elsewhere are absent; one kill is the weakest heat and ten or more the strongest; only the last hour counts.
- `latestKillHeat` / `computeLatestKillHeat` — brightest for the first minute, a steadily falling curve with only fresh kills bright, the newest kill per system deciding, and nothing past six hours.
- `computeIskHeat` — flat at and beyond both ends of the scale, an equal step per tenfold between them, and no heat without a valued kill.
