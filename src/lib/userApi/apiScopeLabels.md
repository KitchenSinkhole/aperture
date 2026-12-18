## apiScopeLabels.ts

**Purpose:** Human-readable labels and short descriptions for every `api_scope` value, shared by the map API settings UI and the device approval page.
**File:** `src/lib/userApi/apiScopeLabels.ts`

---

### API_SCOPE_LABEL
Map from each `ApiScope` to a short settings label (for example `signatures_write` → `Signatures (write)`).

### API_SCOPE_DESCRIPTION
Map from each `ApiScope` to one plain-language line describing what the scope exposes or allows.

---

### formatMissingScopeReason(scope: ApiScope): string
Returns `Does not allow: <label>` for device-approval eligibility messaging when a requested scope is not on the map's exposed list.

### Depends On
- `@/types` (`ApiScope`).

### Consumed by
- `MapApiPanel`, `DeviceApprovalPage`, `src/lib/userApi/device.ts` (approval copy).