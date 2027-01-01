## auditDescribe.ts

**Purpose:** Pure functions that turn one stored map event, its previous values and resolved names into the audit console's row model, and that row model into search text.
**File:** `src/lib/map/auditDescribe.ts`

Imports neither `server-only` nor the DB client, so the job runner and the browser can both load it.

---

### describeAuditEvent({ payload, occurredAt, prev?, tags?, names }: AuditDescribeInput): AuditDescriptor | null
Builds the descriptor (`src/types/index.ts`) for any `MapEventKind`. Returns `null` only for a position-only `system.updated` / `note.updated`. Rendered values are plain text and never truncated.

**Parameters:**
- `payload` — the event payload, already validated by `mapEventPayloadSchema`.
- `occurredAt` — when the event committed; a removed connection's time lived is measured to it.
- `prev` — `AuditPrev`, raw previous values by canonical field key. An absent key gives `from: null` (unknown); a present `null` renders as a dash (`off` for `rally`).
- `tags` — tags of the systems at the time, by `ap_map_system` id (`AuditExtras['tags']`).
- `names` — `AuditNames`, below.

**Behaviour:**
- `changes` lists every changed field except the resets the client folds into a signature edit: a `name` cleared by a type pick or equal to the picked code, and a `type`, `name` and link cleared by a group change. A group change that drops a real link still lists `leads_to`.
- One `bubble` change per connection end and one `settings` change per map toggle, so a key can repeat within `changes`.
- A `map.update` payload carries every field its form shows, so a map name or toggle equal to its value in `prev` is left out of `changes`. One absent from `prev` is listed.
- An unlinked signature's previous `leads_to` is read from the payload when `prev` has none.
- `title` rides every `note.updated` payload, so a rename is reported only when `prev.title` is present or the event changes nothing else. `prev.title` must be recorded only for an actual title edit.
- A signature's `classKind` and `activityOverride` have no canonical key and are reported in `note`.
- `note` also carries, among others, the death facts of a removed connection (cause, time lived, mass, EOL, hole type), a new signature's classification and destination, a share link's redaction profile, and API scopes, expiry and revocation facts.
- Note bodies lose their markdown and colour tags; a link keeps its address.
- A system target has its class label in `security`, and in `code` what stands beside its name: class and tag on an ABC map (`C6A`, `C6 Static`, or `C6` when untagged), the tag alone under any other scheme. The values of a `tag` change read the same way. Those of a `leads_to` change are the system's name with its code. `fromSecurity` and `toSecurity` give the class of either.
- Unresolved names render as `unknown system` / `unknown signature`.
- Never renders a pilot name a payload carries. The one pilot it can name is `names.tokenOwner`.

---

### auditSearchText(descriptor: AuditDescriptor): string
Lower-cased join of everything the descriptor renders: verb, noun, targets with their codes, change labels and values, note. Lower-case a query the same way before matching.

---

### auditTargetText(target: AuditTarget): string
A target as plain text: its label, with a system's code after it.

---

### auditSystemTarget(system: AuditSystem, tag, scheme?): AuditTarget
The target that names a system which has this tag.

---

### auditSystemIds(payload: MapEventPayload, prev?: AuditPrev | null): string[]
Distinct stringified `ap_map_system` ids the event touches, including the far ends a signature was linked to and unlinked from. These are the ids to resolve for `names.systems`, and become the descriptor's `systemIds`.

---

### AUDIT_FIELD_LABELS: Record<AuditFieldKey, string>
Display label per canonical field key.

### AUDIT_EOL_LABELS, AUDIT_CAUSE_LABELS
Display label per EOL stage, and per cause of a connection's death.

### duration(ms: number): string
The two largest units of a time span: `41s`, `41m`, `22h 23m`, `3d 4h`. A negative span is `0s`.

### count(n: number, noun: string, isAtLeast?: boolean): string
A number with its noun, plural where needed: `1 event`, `2,000 events`. With `isAtLeast` it reads as a minimum: `500+ jumps`.

---

### UNKNOWN_SYSTEM, UNKNOWN_SIGNATURE
Labels of a target whose name is unknown. No filter finds them.

### Types
- `AuditSystem` — `{ name: string; security: string | null }`.
- `AuditNames` — `{ systems: ReadonlyMap<string, AuditSystem>; tagScheme?: TagScheme | null; tokenOwner?: string | null }`. `systems` is keyed by `ap_map_system` id. `tagScheme` is the map's; omit it when building stored search text, whose tags then carry the class and so match with and without it. `tokenOwner` is the main of the account owning a token event's token, null when unresolvable. Omit it while actors are hidden and when building stored search text, which is searched with actors hidden too.
- `AuditDescribeInput` — the argument of `describeAuditEvent`.
