## AuditRangePicker

**Purpose:** The "Custom" button and its popover, which set a range by both ends or around a moment.
**File:** `src/components/audit/AuditRangePicker.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| tz | 'eve' \| 'local' | yes | The zone the fields are read and shown in |
| span | AuditSpan \| null | yes | The range the fields start from, or null while its ends are not known |
| isOn | boolean | yes | Marks the button, for a view whose range was set here |
| onChangeZone | (tz) => void | yes | The zone switch in the popover was used |
| onPick | (span: AuditSpan) => void | yes | A range was applied; the popover closes |

### Renders
A popover with two forms: "Custom range" (a date and a time for each end, and the zone switch) and "Around a moment" (one text field and a half-width, 5 minutes unless changed).

### Behaviour & Interactions
- Seconds can be left out. The range includes the whole second of its end.
- An end that is not edited keeps its milliseconds.
- When the zone changes, by the switch here or from outside, the fields are rewritten to show the same instants.
- As the clocks go back, a local time in the repeated hour means the first one in "From" and in a moment, and the last one in "To", when it is typed. A local time the clocks skip is refused.
- What cannot be read, or a range that ends before it starts, is reported on applying, and the view stays.
- The moment field takes pasted text; `parseAuditMoment` says which forms it reads.

### AuditZoneSwitch({ tz, onChange })
The EVE/Local buttons, also used in the page header.

### Depends On
- `@/lib/map/auditTime`, `@/components/ui/popover`, `input`, `button`
