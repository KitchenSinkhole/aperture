## AuditTraceLanes

**Purpose:** A connection's mass, EOL and rolling state over its life, with its jumps and changes on the same time axis.
**File:** `src/components/audit/AuditTraceLanes.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| connection | AuditTraceConnection | yes | Holds the lanes, and whether jumps are known |
| runs | AuditJumpRun[] | yes | Its jumps, gathered (`auditJumpRuns`) |
| events | AuditTraceEvent[] | yes | Source of the change markers |
| tz | 'eve' \| 'local' | yes | Zone of the axis and the tooltips |

### Renders
Five lanes over a time axis. Nothing when the life has no length.

### Behaviour & Interactions
- A segment without a value reads "unknown". Each segment tells its value, ends and duration on hover.
- The jump lane says why it has no markers: hidden during Blackout, not recorded, or none logged.
- Changes are marked for the connection and its linked signatures, not for nearby events. Those outside the life are left out.

### Exports
- `eolText(eol)`: an EOL state in words, with "estimated" where the age-based estimate set it.
- `jumpsMissing(connection)`: why there are no jumps to show, or null when there are some.

### Depends On
- `AuditTable` (`ACTION_STYLE`, `targetSeparator`), `AuditTraceTimeline` (`jumpRunText`), `@/lib/map/auditDescribe`, `@/lib/map/auditTime`
