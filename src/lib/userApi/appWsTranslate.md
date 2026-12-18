## appWsTranslate.ts

**Purpose:** Maps realtime bus envelopes to the JSON frames linked apps receive on `WSS /ws/app`.
**File:** `src/lib/userApi/appWsTranslate.ts`

---

### AppWsOutbound
Wire union: `{ type: 'event', mapId, resource, eventId, kind, data }`, `{ type: 'connected', mapId, build }`, or `{ type: 'resync', resources }`.

### AppWsClientContext
`record`, `standingReady` (`false` drops pilot frames until auth standing is refreshed), `ownCharacterIds` (account character ids for Blackout logout filtering; `null` fails closed), and `intelTenantAdmitted` (`requireIntelTenant` result; `null` fails closed). Unknown blackout standing defaults fail-closed (`active: true`).

---

### translateBusMessageForApp(message: ServerToClientMessage, ctx: AppWsClientContext): AppWsOutbound | null
Pure. Returns a frame when the token's effective scopes (`effectiveUserApiScopes`) admit the message and Blackout, intel-tenancy and notes-redaction rules allow it; otherwise `null`.

**mapUpdate** — `api.sync_changed` → `{ type: 'resync', resources: ['sync'] }` (no extra scope). `system.*`, `connection.*`, `map.update` → resource `map` with `map` scope; signature kinds → `signatures`; note kinds → `notes`. Strips `intelNotes` from system payloads when the token lacks `notes`. Uses `eventId` from the map-event payload; removals narrow `data` to an id.

**characterUpdate / characterLogout** — resource `pilots`; drops other accounts' pilots when Blackout hides them; under Blackout, `characterLogout` is narrowed to `ownCharacterIds` (dropped when empty or standing unknown).

**connectionMassLog** — resource `mass_log`; dropped entirely under Blackout.

**systemNotification** — killmail kind only → resource `kills`.

**structureIntel** — resource `structures`; only when `intelTenantAdmitted === true`.

### Depends On
- `@/lib/auth/blackout`, `@/lib/userApi/authorize` (`effectiveUserApiScopes`), `@/lib/realtime/protocol`.