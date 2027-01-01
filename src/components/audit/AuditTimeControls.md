## AuditTimeControls

**Purpose:** The time card of the audit page: presets, custom range, "Reset zoom" and the histogram.
**File:** `src/components/audit/AuditTimeControls.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| range | AuditRange | yes | The range of the view |
| tz | 'eve' \| 'local' | yes | The zone times are shown and typed in |
| summary | (AuditSummary & { now }) \| null | yes | The counts of the view, or null while there are none. `now` is the end of a preset |
| onChangeRange | (range: AuditRange) => void | yes | A preset, a custom range, a bar or "Reset zoom" was chosen |
| onChangeZone | (tz) => void | yes | The zone was switched in the picker |

### Renders
A button per preset, the `AuditRangePicker` button, "Reset zoom" in a zoomed view, both ends of the range to the second, and `AuditHistogram`.

### Behaviour & Interactions
- Zooming records where it started in `range.zoomedFrom`, a preset or a custom range. Zooming again keeps the first one, and "Reset zoom" goes back to it. No preset is marked while zoomed.
- The ends of a preset are the start of the first bucket and the summary's `now`, so they move only with the counts. Without counts the text reads "Up to now".
- Times are left out of the server render, which does not know the browser's zone.

### Depends On
- `AuditRangePicker`, `AuditHistogram`, `@/components/ui/button`, `@/lib/map/auditTime`, `@/lib/map/auditQuery` (`AUDIT_RANGE_PRESETS`)
