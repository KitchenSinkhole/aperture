## appWsTranslate.ts

**Purpose:** Maps realtime bus envelopes to the JSON frames linked apps receive on `WSS /ws/app`.
**File:** `src/lib/userApi/appWsTranslate.ts`

---

### AppWsOutbound
Wire union: `{ type: 'event', mapId, resource, eventId, kind, data }`, `{ type: 'connected', mapId, build }`, or `{ type: 'resync', resources }`.

---

### translateBusMessageForApp(message: ServerToClientMessage, record: UserApiTokenRecord): AppWsOutbound | null
Pure. Returns a frame when the token's effective scopes (`effectiveUserApiScopes`) admit the message and Blackout rules allow it; otherwise `null`.

**mapUpdate** — `system.*`, `connection.*`, `map.update` → resource `map` with `map` scope; signature kinds → `signatures`; note kinds → `notes`. Uses `eventId` from the map-event payload; removals narrow `data` to an id.

**characterUpdate / characterLogout** — resource `pilots`; drops other accounts' pilots when Blackout hides them; strips to user-API pilot fields on update.

**connectionMassLog** — resource `mass_log`; dropped entirely under Blackout.

**systemNotification** — killmail kind only → resource `kills`.

**structureIntel** — resource `structures`; create/update/delete payloads with scope on the app socket only.

### Depends On
- `@/lib/auth/blackout`, `@/lib/userApi/authorize` (`effectiveUserApiScopes`), `@/lib/realtime/protocol`.