## AuditTargetLabel

**Purpose:** What an audit event's target is called, with a system and its tag in the colour the map gives its class.
**File:** `src/components/audit/AuditTargetLabel.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| target | AuditTarget | yes | The target to name |

### Renders
The label, and for a system its `code` in bold after it. A target without a class keeps the colour of the text around it.

### Exports
- `AuditTargetList({ targets, separator, quoteTitles? })`: the targets of an event in a line of text. `quoteTitles` puts note and link titles in quotes.
- `systemTextStyle(security)`: the text colour of a class label, undefined without one.

### Depends On
- `systemClassColor` (`@/components/map/styling`)
