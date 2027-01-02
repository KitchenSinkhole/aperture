## PrimeTimePicker

**Purpose:** Picks the hour of the EVE week the Prime time heatmap shows.
**File:** `src/components/map/PrimeTimePicker.tsx`

### Props
Those of `PrimeTimeChoice`:

| Prop | Type | Required | Description |
|---|---|---|---|
| at | EveHour | yes | The hour showing |
| isNow | boolean | yes | Whether it follows the clock |
| choose | (at: EveHour \| null) => void | yes | Called with a new hour, or null to follow the clock |

### Renders
The hour showing in words ("Friday 21:00 EVE") beside a "Now" toggle, then a row of seven weekdays, Sunday first, then an hour slider.

### Behaviour & Interactions
- Picking a weekday keeps the hour, and moving the slider keeps the weekday. Either one stops following the clock.
- The weekdays are native radio buttons and the hours a native slider, so both work with the arrow keys.
- Takes pointer events of its own, and using it never drags or pans the canvas.

### Depends On
- `Button` (`@/components/ui/button`)
- `WEEKDAYS` (`@/lib/map/activityGrid`)
