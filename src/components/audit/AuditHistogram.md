## AuditHistogram

**Purpose:** Event counts over the view's range as bars, with removals marked.
**File:** `src/components/audit/AuditHistogram.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| summary | (AuditSummary & { now }) \| null | yes | The counts, or null while there are none |
| range | AuditRange | yes | The range the counts are for |
| tz | 'eve' \| 'local' | yes | The zone of the labels |
| onZoom | (span: AuditSpan) => void | yes | A bar was clicked |

### Renders
A button per bucket, scaled to the largest one, over the two ends of the range and a legend. Without counts the space stays empty at the same height.

### Behaviour & Interactions
- A bar's label and tooltip give its time span, events and removals.
- `onZoom` gets a span that holds exactly the events the bar counts. The last bar ends with the range, or with the summary's `now` for a preset.
- A bucket without events cannot be clicked. Any other is visible however small its share.

### Depends On
- `@/lib/map/auditTime` (`auditBucketSpan`, `auditClock`)
