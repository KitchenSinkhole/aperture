## page.tsx (map audit log)

**Purpose:** The audit log of one map (`/map/<id>/audit`).
**File:** `src/app/(app)/map/[mapId]/audit/page.tsx`

### Renders
`<AuditConsole>` with the map's id and name, or the map page's "Map not found" card.

### Behaviour & Interactions
- Gated by the `audit_view` capability. A malformed id, a missing or unviewable map and a viewer without the capability all get the same card.
- Loads no events. The console reads its view from the URL in the browser and fetches it from the audit API.
- The segment resolves ahead of the map view's optional catch-all route beside it.
- Session gating is handled by the `(app)` layout.

### Depends On
- `@/components/audit/AuditConsole`, `@/components/map/MapEmptyState`, `@/lib/auth/rights` (`requireMapCapability`), `@/lib/map/loadMap` (`loadMapSettings`), `@/lib/session` (`requireSession`).
