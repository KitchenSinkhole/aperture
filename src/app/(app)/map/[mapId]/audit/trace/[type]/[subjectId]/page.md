## page.tsx (map audit trace)

**Purpose:** The lifespan of one entity of a map (`/map/<id>/audit/trace/<type>/<subjectId>`).
**File:** `src/app/(app)/map/[mapId]/audit/trace/[type]/[subjectId]/page.tsx`

### Renders
`<AuditTrace>`, the map page's "Map not found" card, or a "Nothing to trace" card.

### Behaviour & Interactions
- Gated by the `audit_view` capability. A malformed map id, a missing or unviewable map and a viewer without the capability all get the "Map not found" card, whatever the rest of the address says.
- `type` is `system`, `connection`, `signature` or `note`. Any other type, or an id that is no number, gets "Nothing to trace".
- Loads no events and does not check that the entity exists. `AuditTrace` fetches the trace from the audit API in the browser.
- Session gating is handled by the `(app)` layout.

### Depends On
- `@/components/audit/AuditTrace`, `@/components/map/MapEmptyState`, `@/lib/auth/rights` (`requireMapCapability`), `@/lib/map/auditTrace` (`readAuditTraceRequest`), `@/lib/map/loadMap` (`loadMapSettings`), `@/lib/session` (`requireSession`).
