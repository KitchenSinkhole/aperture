import type { MapEventPayload } from '@/lib/realtime/protocol';
import { NOTE_TEXT_COLORS } from '@/lib/map/noteMarkdown';
import type {
  ApiTokenRevokeReason,
  AuditAction,
  AuditChange,
  AuditDescriptor,
  AuditExtras,
  AuditFieldKey,
  AuditMapSetting,
  AuditPrev,
  AuditSubjectType,
  AuditTarget,
  ConnectionDeathCause,
  MapCapability,
  SharePresenceMode,
  TagScheme,
  WhJumpMass,
} from '@/types';

// No `import 'server-only'` and no DB client: `commitMapEvent` calls this from the
// job runner (bare tsx), and the audit page renders the same labels in the browser.

type EventOf<K extends MapEventPayload['kind']> = Extract<MapEventPayload, { kind: K }>;

export interface AuditSystem {
  name: string;
  /** `universe_system.security`: its class label. */
  security: string | null;
}

export interface AuditNames {
  /** System by stringified `ap_map_system` id. Resolve the ids `auditSystemIds` returns. */
  systems: ReadonlyMap<string, AuditSystem>;
  /**
   * The map's scheme, which decides how a tag reads. Leave it out when building
   * `search_text`: tags then carry the class, which holds the bare tag too.
   */
  tagScheme?: TagScheme | null;
  /**
   * Main character of the account owning the token an `api.token_revoked` /
   * `api.token_suspended` event names; null when it cannot be resolved. Leave it
   * out when the reader may not see pilots, and when building `search_text`,
   * which is searched with actors hidden too.
   */
  tokenOwner?: string | null;
}

export interface AuditDescribeInput {
  payload: MapEventPayload;
  /** When the event committed. A removed connection's lifetime is measured to it. */
  occurredAt: Date;
  prev?: AuditPrev | null;
  /** Tags of the systems at the time, as in `AuditExtras`. */
  tags?: AuditExtras['tags'] | null;
  names: AuditNames;
}

/** What the helpers below need to name a system as it was when the event happened. */
type Names = AuditNames & { tags: NonNullable<AuditExtras['tags']> };

/** How a known-empty value renders. */
const EMPTY = '—';

/** What a target reads when its event does not name it, or its name cannot be resolved. */
export const UNKNOWN_SYSTEM = 'unknown system';
export const UNKNOWN_SIGNATURE = 'unknown signature';

export const AUDIT_FIELD_LABELS: Record<AuditFieldKey, string> = {
  status: 'status',
  alias: 'alias',
  tag: 'tag',
  intel: 'intel',
  locked: 'locked',
  rally: 'rally',
  scope: 'scope',
  mass: 'mass',
  size: 'max ship size',
  eol: 'EOL',
  rolling: 'rolling',
  preserve_mass: 'preserve mass',
  static: 'static',
  bubble: 'bubble',
  group: 'group',
  type: 'type',
  name: 'name',
  leads_to: 'leads to',
  notes: 'notes',
  lifetime: 'lifetime',
  title: 'title',
  body: 'body',
  severity: 'severity',
  settings: 'settings',
};

const SETTING_LABEL: Record<AuditMapSetting, string> = {
  deleteExpiredConnections: 'delete expired connections',
  deleteEolConnections: 'delete EOL connections',
  autoEolConnections: 'estimate EOL from wormhole age',
  trackAbyssalJumps: 'track abyssal jumps',
};
const MAP_SETTINGS = Object.keys(SETTING_LABEL) as AuditMapSetting[];

const SCOPE_LABEL: Record<NonNullable<AuditPrev['scope']>, string> = {
  wh: 'wormhole',
  stargate: 'stargate',
  jumpbridge: 'jump bridge',
  abyssal: 'abyssal',
};

const SIZE_LABEL: Record<WhJumpMass, string> = {
  s: 'small',
  m: 'medium',
  l: 'large',
  xl: 'x-large',
};

export const AUDIT_EOL_LABELS: Record<NonNullable<AuditPrev['eol']>, string> = {
  none: 'none',
  eol: '~4h',
  critical: 'critical (~1h)',
  expired: 'expired',
};

export const AUDIT_CAUSE_LABELS: Record<ConnectionDeathCause, string> = {
  manual_removed: 'by hand',
  rolled: 'rolled',
  sig_orphaned: 'signature gone',
  eol_reaped: 'end of life',
  expired_swept: 'expired',
};

const CAPABILITY_LABEL: Record<Exclude<MapCapability, 'view'>, string> = {
  audit_view: 'audit-log access',
  settings_manage: 'settings management',
  webhooks_manage: 'webhook management',
  map_import: 'map import',
  map_export: 'map export',
  map_delete: 'map deletion',
  share_manage: 'share-link management',
  api_manage: 'user API management',
};

const PRESENCE_LABEL: Record<SharePresenceMode, string> = {
  none: 'pilots hidden',
  anonymous: 'pilot counts only',
  full: 'pilots named',
};

const REVOKE_REASON_LABEL: Record<ApiTokenRevokeReason, string> = {
  creator: 'by its owner',
  manager: 'by a map manager',
  admin: 'by an admin',
  abuse: 'after repeated rate-limit abuse',
};

/**
 * Turn one stored event into the audit row model. Returns null for a position-only
 * `system.updated` or `note.updated` (a canvas drag), which the log never shows.
 */
export function describeAuditEvent(input: AuditDescribeInput): AuditDescriptor | null {
  const { payload: ev, occurredAt } = input;
  const prev = input.prev ?? {};
  const names: Names = { ...input.names, tags: input.tags ?? {} };
  const base = { systemIds: auditSystemIds(ev, prev) };

  switch (ev.kind) {
    case 'system.added':
      return row(base, 'system', ev.id, 'added', { targets: [systemById(ev.id, names, ev.name)] });
    case 'system.removed':
      return row(base, 'system', ev.id, 'removed', { targets: [systemById(ev.id, names)] });
    case 'system.updated': {
      const changes = systemChanges(ev, prev, names);
      if (changes.length === 0 && isMove(ev)) return null;
      return row(base, 'system', ev.id, 'changed', {
        targets: [systemById(ev.id, names)],
        changes,
      });
    }

    case 'connection.create':
      return row(base, 'connection', ev.id, 'added', {
        targets: endpoints(ev, names),
        note: ev.scope === 'wh' ? null : SCOPE_LABEL[ev.scope],
      });
    case 'connection.update':
      return row(base, 'connection', ev.id, 'changed', {
        targets: endpoints(ev, names),
        changes: connectionChanges(ev, prev, names),
        note: ev.eolStage === 'eol' && ev.eolSource === 'auto' ? 'estimated from age' : null,
      });
    case 'connection.delete':
      return row(base, 'connection', ev.id, 'removed', {
        targets: endpoints(ev, names),
        note: deathFacts(ev, occurredAt),
      });

    case 'signature.create':
      return row(base, 'signature', ev.id, 'added', {
        targets: [signature(ev.sigId), systemById(ev.mapSystemId, names)],
        note: signatureFacts(ev, names),
      });
    case 'signature.update':
      return row(base, 'signature', ev.id, 'changed', {
        targets: [signature(ev.sigId), systemById(ev.mapSystemId, names)],
        changes: signatureChanges(ev, prev, names),
        note: signatureUpdateNote(ev),
      });
    case 'signature.delete':
      return row(base, 'signature', ev.id, 'removed', {
        targets: [signature(ev.sigId), systemById(ev.mapSystemId, names)],
      });

    case 'note.created':
      return row(base, 'note', ev.id, 'added', {
        targets: [title(ev.title)],
        note: ev.severity === 'neutral' ? null : ev.severity,
      });
    case 'note.updated': {
      const changes = noteChanges(ev, prev);
      if (changes.length === 0) return null;
      return row(base, 'note', ev.id, 'changed', { targets: [title(ev.title)], changes });
    }
    case 'note.deleted':
      return row(base, 'note', ev.id, 'removed', { targets: [title(ev.title)] });

    case 'map.create':
      return row(base, 'map', null, 'added', { verb: 'Created', targets: [title(ev.name)] });
    case 'map.update':
      return row(base, 'map', null, 'changed', {
        noun: ev.name === undefined ? 'map settings' : 'map',
        changes: mapChanges(ev, prev),
      });
    case 'map.delete':
      return ev.deletedAt
        ? row(base, 'map', null, 'removed', { verb: 'Deleted', note: '30-day grace' })
        : row(base, 'map', null, 'changed', { verb: 'Restored' });
    case 'map.restore':
      return row(base, 'map', null, 'changed', { verb: 'Restored' });
    case 'map.purge':
      return row(base, 'map', null, 'removed', { verb: 'Purged', note: 'permanently' });

    case 'access.granted':
      return row(base, 'access', null, 'added', {
        verb: 'Granted',
        noun: CAPABILITY_LABEL[ev.capability],
        targets: [title(ev.roleName)],
      });
    case 'access.revoked':
      return row(base, 'access', null, 'removed', {
        verb: 'Revoked',
        noun: CAPABILITY_LABEL[ev.capability],
        targets: [title(ev.roleName)],
      });

    case 'share.created':
      return row(base, 'access', null, 'added', {
        verb: 'Published',
        noun: 'share link',
        targets: [title(ev.label)],
        note: joinFacts([
          PRESENCE_LABEL[ev.presenceMode],
          ev.showSignatures && 'signatures shown',
          ev.showConnectionSigIds && 'hole sig IDs shown',
          ev.showBubbles && 'bubbled ends shown',
          expiry(ev.expiresAt),
        ]),
      });
    case 'share.revoked':
      return row(base, 'access', null, 'removed', {
        verb: 'Revoked',
        noun: 'share link',
        targets: [title(ev.label)],
      });

    case 'api.enabled':
      return row(base, 'access', null, 'added', {
        verb: 'Enabled',
        noun: 'user API',
        note: scopeFacts(ev.scopes),
      });
    case 'api.disabled':
      return row(base, 'access', null, 'removed', { verb: 'Disabled', noun: 'user API' });
    case 'api.scopes_changed':
      return row(base, 'access', null, 'changed', {
        noun: 'user API scopes',
        note: joinFacts([
          ev.added.length > 0 && `added ${ev.added.join(', ')}`,
          ev.removed.length > 0 && `removed ${ev.removed.join(', ')}`,
        ]),
      });
    case 'api.token_created':
      return row(base, 'access', null, 'added', {
        verb: 'Created',
        noun: 'API token',
        targets: [title(ev.label)],
        note: joinFacts([scopeFacts(ev.scopes), expiry(ev.expiresAt)]),
      });
    case 'api.token_revoked':
      return row(base, 'access', null, 'removed', {
        verb: 'Revoked',
        noun: 'API token',
        targets: [title(ev.label)],
        note: joinFacts([ownerFact(names), REVOKE_REASON_LABEL[ev.reason]]),
      });
    case 'api.token_suspended':
      return row(base, 'access', null, 'changed', {
        verb: 'Suspended',
        noun: 'API token',
        targets: [title(ev.label)],
        note: joinFacts([
          ownerFact(names),
          'rate-limit abuse',
          `strike ${ev.strike}`,
          `until ${eveMinute(ev.until)}`,
        ]),
      });

    default:
      return ev satisfies never;
  }
}

/**
 * Lower-cased plain text of everything the descriptor renders, for `search_text`.
 * Queries against it must be lower-cased the same way.
 */
export function auditSearchText(descriptor: AuditDescriptor): string {
  const { verb, noun, targets, changes, note } = descriptor;
  return [
    verb,
    noun,
    ...targets.map(auditTargetText),
    ...changes.flatMap((c) => [c.label, c.from, c.to]),
    note,
  ]
    .filter((part) => part !== null && part !== '')
    .join(' ')
    .toLowerCase();
}

/**
 * Every `ap_map_system` id an event touches, stringified and distinct: the system
 * itself, both ends of a connection, or a signature's own system plus the ends it
 * was linked to and unlinked from.
 */
export function auditSystemIds(ev: MapEventPayload, prev?: AuditPrev | null): string[] {
  const ids: (string | null | undefined)[] = [];
  switch (ev.kind) {
    case 'system.added':
    case 'system.removed':
    case 'system.updated':
      ids.push(ev.id);
      break;
    case 'connection.create':
    case 'connection.update':
    case 'connection.delete':
      ids.push(ev.source, ev.target);
      break;
    case 'signature.create':
      ids.push(ev.mapSystemId, ev.leadsToMapSystemId);
      break;
    case 'signature.update':
      ids.push(ev.mapSystemId, ev.leadsToMapSystemId, prev?.leads_to);
      break;
    case 'signature.delete':
      ids.push(ev.mapSystemId);
      break;
    default:
      break;
  }
  return [...new Set(ids.filter((id): id is string => !!id))];
}

const ACTION_VERB: Record<AuditAction, string> = {
  added: 'Added',
  changed: 'Changed',
  removed: 'Removed',
};

function row(
  base: Pick<AuditDescriptor, 'systemIds'>,
  subjectType: AuditSubjectType,
  subjectId: string | null,
  action: AuditAction,
  parts: Partial<Pick<AuditDescriptor, 'verb' | 'noun' | 'targets' | 'changes' | 'note'>>,
): AuditDescriptor {
  return {
    subjectType,
    subjectId,
    action,
    verb: parts.verb ?? ACTION_VERB[action],
    noun: parts.noun ?? subjectType,
    targets: parts.targets ?? [],
    changes: parts.changes ?? [],
    note: parts.note ?? null,
    systemIds: base.systemIds,
  };
}

/** A target as plain text: its label, and a system's code after it. */
export function auditTargetText({ label, code }: AuditTarget): string {
  return code ? `${label} ${code}` : label;
}

/** The chip of a system that had this tag. */
export function auditSystemTarget(
  { name, security }: AuditSystem,
  tag: string | null | undefined,
  scheme?: TagScheme | null,
): AuditTarget {
  const code = systemCode(security, tag, scheme);
  return { kind: 'system', label: name, security, ...(code && { code }) };
}

/**
 * How a system is called beside its name. ABC letters repeat in every class, so there the
 * class belongs to the code: `C6A`. Tags of other schemes stand alone.
 */
function systemCode(
  security: string | null,
  tag: string | null | undefined,
  scheme: TagScheme | null | undefined,
): string {
  if (!security || (scheme && scheme !== 'abc')) return tag ?? '';
  if (!tag) return security;
  // `C6A` and `C6B2`, but `C6 Static`.
  return tag.length > 2 ? `${security} ${tag}` : `${security}${tag}`;
}

/** `name` is what the event itself calls the system. */
function systemById(id: string | undefined, names: Names, name?: string): AuditTarget {
  const known = id === undefined ? undefined : names.systems.get(id);
  if (!known) return { kind: 'system', label: name ?? UNKNOWN_SYSTEM };
  return auditSystemTarget(
    { name: name ?? known.name, security: known.security },
    names.tags[id!],
    names.tagScheme,
  );
}

const systemText = (id: string, names: Names): string => auditTargetText(systemById(id, names));

function endpoints(ev: { source?: string; target?: string }, names: Names): AuditTarget[] {
  return [systemById(ev.source, names), systemById(ev.target, names)];
}

function signature(sigId: string | undefined): AuditTarget {
  return { kind: 'signature', label: sigId ?? UNKNOWN_SIGNATURE };
}

function title(label: string): AuditTarget {
  return { kind: 'title', label };
}

function isMove(ev: { positionX?: number; positionY?: number }): boolean {
  return ev.positionX !== undefined || ev.positionY !== undefined;
}

/**
 * Build one change. `next` is the new raw value and `prev[key]` the old one, both
 * rendered by `render`, which never sees an empty value.
 */
function change<K extends AuditFieldKey>(
  prev: AuditPrev,
  key: K,
  next: AuditPrev[K],
  render: (value: NonNullable<AuditPrev[K]>) => string = String,
): AuditChange {
  const before = prev[key];
  return {
    key,
    label: AUDIT_FIELD_LABELS[key],
    from: before === undefined ? null : show(before, render),
    to: show(next, render),
  };
}

function show<T>(value: T, render: (value: NonNullable<T>) => string): string {
  return value === null || value === undefined ? EMPTY : render(value) || EMPTY;
}

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');
const onOff = (value: boolean): string => (value ? 'on' : 'off');

function flagFrom(value: boolean | undefined, render: (v: boolean) => string): string | null {
  return value === undefined ? null : render(value);
}

function systemChanges(
  ev: EventOf<'system.updated'>,
  prev: AuditPrev,
  names: Names,
): AuditChange[] {
  const changes: AuditChange[] = [];
  if (ev.status !== undefined) changes.push(change(prev, 'status', ev.status));
  if (ev.alias !== undefined) changes.push(change(prev, 'alias', ev.alias));
  if (ev.tag !== undefined) {
    const security = names.systems.get(ev.id)?.security ?? null;
    changes.push({
      ...change(prev, 'tag', ev.tag, (tag) => tag && systemCode(security, tag, names.tagScheme)),
      ...(prev.tag && { fromSecurity: security }),
      ...(ev.tag && { toSecurity: security }),
    });
  }
  if (ev.intelNotes !== undefined) changes.push(change(prev, 'intel', ev.intelNotes, oneLine));
  if (ev.locked !== undefined) changes.push(change(prev, 'locked', ev.locked, yesNo));
  if (ev.rallyAt !== undefined) {
    changes.push({
      key: 'rally',
      label: AUDIT_FIELD_LABELS.rally,
      from: prev.rally === undefined ? null : onOff(!!prev.rally),
      to: onOff(!!ev.rallyAt),
    });
  }
  return changes;
}

function connectionChanges(
  ev: EventOf<'connection.update'>,
  prev: AuditPrev,
  names: Names,
): AuditChange[] {
  const changes: AuditChange[] = [];
  if (ev.scope !== undefined) changes.push(change(prev, 'scope', ev.scope, (v) => SCOPE_LABEL[v]));
  if (ev.massStatus !== undefined) changes.push(change(prev, 'mass', ev.massStatus));
  if (ev.jumpMassClass !== undefined) {
    changes.push(change(prev, 'size', ev.jumpMassClass, (v) => SIZE_LABEL[v]));
  }
  if (ev.eolStage !== undefined)
    changes.push(change(prev, 'eol', ev.eolStage, (v) => AUDIT_EOL_LABELS[v]));
  if (ev.isRolling !== undefined) changes.push(change(prev, 'rolling', ev.isRolling, onOff));
  if (ev.preserveMass !== undefined) {
    changes.push(change(prev, 'preserve_mass', ev.preserveMass, onOff));
  }
  if (ev.isStatic !== undefined) changes.push(change(prev, 'static', ev.isStatic, yesNo));
  for (const end of ['source', 'target'] as const) {
    const bubbled = end === 'source' ? ev.sourceBubbled : ev.targetBubbled;
    if (bubbled === undefined) continue;
    changes.push({
      key: 'bubble',
      label: `${AUDIT_FIELD_LABELS.bubble} at ${systemById(ev[end], names).label}`,
      from: flagFrom(prev.bubble?.[end], yesNo),
      to: yesNo(bubbled),
    });
  }
  return changes;
}

/**
 * The client folds field resets into a primary edit: picking a wormhole type clears
 * `name` (which mirrors the code), and changing the group clears the type, the name
 * and, to or from `wormhole`, the link. Those clears are left out so the row reports
 * the edit the pilot made, except a link clear that dropped a real link.
 */
function signatureChanges(
  ev: EventOf<'signature.update'>,
  prev: AuditPrev,
  names: Names,
): AuditChange[] {
  const changes: AuditChange[] = [];
  const groupChanged = ev.groupKey !== undefined;
  const typeChanged = ev.typeId !== undefined || ev.wormholeCode !== undefined;
  const code = ev.wormholeCode ?? (ev.typeId != null ? `type ${ev.typeId}` : null);

  if (ev.groupKey !== undefined) changes.push(change(prev, 'group', ev.groupKey));
  if (typeChanged && (code !== null || !groupChanged)) changes.push(change(prev, 'type', code));
  if (ev.name !== undefined) {
    const isReset = !ev.name || ev.name === code;
    if (!isReset || (!groupChanged && !typeChanged)) changes.push(change(prev, 'name', ev.name));
  }
  const hadNoLink =
    prev.leads_to === undefined ? ev.leadsToMapSystemId === null : prev.leads_to === null;
  const isLinkReset = groupChanged && ev.mapConnectionId === null && hadNoLink;
  if (ev.mapConnectionId !== undefined && !isLinkReset) {
    const far = ev.leadsToMapSystemId ?? undefined;
    const linked = ev.mapConnectionId !== null;
    // An unlink's payload names the end it was unlinked from, so its previous
    // value is known even without `prev`.
    const before = prev.leads_to === undefined && !linked ? far : prev.leads_to;
    const from = before ? systemById(before, names) : null;
    const to = linked ? systemById(far, names) : null;
    changes.push({
      key: 'leads_to',
      label: AUDIT_FIELD_LABELS.leads_to,
      from: from ? auditTargetText(from) : before === undefined ? null : EMPTY,
      to: to ? auditTargetText(to) : EMPTY,
      ...(from?.security && { fromSecurity: from.security }),
      ...(to?.security && { toSecurity: to.security }),
    });
  }
  if (ev.eolStage !== undefined)
    changes.push(change(prev, 'eol', ev.eolStage, (v) => AUDIT_EOL_LABELS[v]));
  if (ev.description !== undefined) changes.push(change(prev, 'notes', ev.description, oneLine));
  if (ev.expiresAt !== undefined) changes.push(change(prev, 'lifetime', ev.expiresAt, eveMinute));
  return changes;
}

/** The two signature fields that have no canonical field key of their own. */
function signatureUpdateNote(ev: EventOf<'signature.update'>): string | null {
  return joinFacts([
    ev.classKind !== undefined && `scanned as ${ev.classKind ?? 'unknown'}`,
    ev.activityOverride !== undefined && `activity ${ev.activityOverride ?? 'auto'}`,
  ]);
}

function signatureFacts(ev: EventOf<'signature.create'>, names: Names): string | null {
  const isWormhole = ev.groupKey === 'wormhole' || !!ev.wormholeCode;
  return joinFacts([
    isWormhole
      ? ['wormhole', ev.wormholeCode].filter(Boolean).join(' ')
      : ev.groupKey && `${ev.groupKey} site`,
    ev.name !== ev.wormholeCode && ev.name,
    ev.leadsToMapSystemId && `leads to ${systemText(ev.leadsToMapSystemId, names)}`,
  ]);
}

function noteChanges(ev: EventOf<'note.updated'>, prev: AuditPrev): AuditChange[] {
  const changes: AuditChange[] = [];
  if (ev.content !== undefined) changes.push(change(prev, 'body', ev.content, noteBodyText));
  if (ev.severity !== undefined) changes.push(change(prev, 'severity', ev.severity));
  if (ev.locked !== undefined) changes.push(change(prev, 'locked', ev.locked, yesNo));
  // `title` rides every note update to name the note, so on its own it proves no
  // rename: that takes a recorded previous title, or an event with nothing else in it.
  if (prev.title !== undefined || (changes.length === 0 && !isMove(ev))) {
    changes.unshift(change(prev, 'title', ev.title));
  }
  return changes;
}

/**
 * The settings forms submit every field they show, so a field in the payload is a
 * change only if it differs from its previous value, or that value is unknown.
 */
function mapChanges(ev: EventOf<'map.update'>, prev: AuditPrev): AuditChange[] {
  const changes: AuditChange[] = [];
  if (ev.name !== undefined && ev.name !== prev.name) changes.push(change(prev, 'name', ev.name));
  for (const setting of MAP_SETTINGS) {
    const value = ev[setting];
    if (value === undefined || value === prev.settings?.[setting]) continue;
    changes.push({
      key: 'settings',
      label: SETTING_LABEL[setting],
      from: flagFrom(prev.settings?.[setting], onOff),
      to: onOff(value),
    });
  }
  return changes;
}

/** The death snapshot as one line. Events written before the snapshot existed have none. */
function deathFacts(ev: EventOf<'connection.delete'>, occurredAt: Date): string | null {
  const isHole = ev.scope === undefined || ev.scope === 'wh';
  return joinFacts([
    ev.cause && AUDIT_CAUSE_LABELS[ev.cause],
    ev.bornAt && `lived ${duration(occurredAt.getTime() - Date.parse(ev.bornAt))}`,
    !isHole && ev.scope && SCOPE_LABEL[ev.scope],
    isHole && ev.massStatus && `mass ${ev.massStatus}`,
    isHole &&
      ev.eolStage &&
      `EOL ${AUDIT_EOL_LABELS[ev.eolStage]}${ev.eolStage === 'eol' && ev.eolSource === 'auto' ? ', estimated' : ''}`,
    ev.wormholeCode && `hole type ${ev.wormholeCode}`,
  ]);
}

function ownerFact(names: AuditNames): string | false {
  return names.tokenOwner !== undefined && `owned by ${names.tokenOwner ?? 'an unknown pilot'}`;
}

function scopeFacts(scopes: readonly string[]): string {
  return scopes.length > 0 ? `scopes ${scopes.join(', ')}` : 'no scopes';
}

function expiry(expiresAt: string | null): string {
  return expiresAt ? `expires ${expiresAt.slice(0, 10)}` : 'no expiry';
}

function joinFacts(facts: (string | false | null | undefined)[]): string | null {
  return facts.filter(Boolean).join(' · ') || null;
}

/** `2026-11-21 14:30 EVE` from an ISO instant. */
function eveMinute(iso: string): string {
  return `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} EVE`;
}

/** The two largest units of a span: `41s`, `41m`, `22h 23m`, `3d 4h`. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** `1 event`, `2,000 events`, or `500+ jumps` where there can be more than `n`. */
export function count(n: number, noun: string, isAtLeast = false): string {
  return `${n.toLocaleString('en-US')}${isAtLeast ? '+' : ''} ${noun}${n === 1 && !isAtLeast ? '' : 's'}`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A markdown link's `(address "title")`, capturing the address. */
const LINK_TARGET = String.raw`\(\s*((?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)`;
const LINK = new RegExp(String.raw`!?\[([^\]]*)\]${LINK_TARGET}`, 'g');
const BARE_ADDRESS = /(?:https?:\/\/|www\.)[^\s<>[\]*`]*[^\s<>[\]*`_~]/g;

// `[red](address)` is a link whose text is a colour name, not a colour tag.
const COLOR_NAMES = Object.keys(NOTE_TEXT_COLORS).join('|');
const COLOR_TAG = new RegExp(
  String.raw`\[/(?:${COLOR_NAMES})\]|\[(?:${COLOR_NAMES})\](?!${LINK_TARGET})`,
  'g',
);

/** Paired markers around text that may wrap lines but not cross a blank one. */
const PAIRED_MARKERS = ['\\*\\*', '__', '~~'].map(
  (marker) => new RegExp(String.raw`${marker}(?=\S)((?:[^\n]|\n(?!\s*\n))+?)${marker}`, 'g'),
);

/** A note body without its markdown and colour tags. A link keeps its address. */
function noteBodyText(markdown: string): string {
  // Addresses sit out the marker stripping behind private-use placeholders, since
  // `_` and `*` are ordinary characters in them.
  const addresses: string[] = [];
  const hold = (address: string) => `\uE000${addresses.push(address) - 1}\uE001`;

  let text = markdown
    .replace(COLOR_TAG, '')
    .replace(LINK, (_, label: string, address: string) => `${label} (${hold(address)})`)
    .replace(BARE_ADDRESS, hold)
    .replace(/^[ \t>]*(?:[-*_][ \t]*){3,}$/gm, '')
    .replace(
      /^[ \t]*(?:>[ \t]*|[-*+](?:[ \t]+|$)(?:\[[ xX]\][ \t]+)?)*(?:#{1,6}(?:[ \t]+|$))?/gm,
      '',
    );
  for (const marker of PAIRED_MARKERS) text = text.replace(marker, '$1');
  text = text
    .replace(/(?<![\w*])\*(?=\S)((?:[^*\n]|\n(?!\s*\n))+)\*(?![\w*])/g, '$1')
    .replace(/(?<!\w)_(?=\S)((?:[^_\n]|\n(?!\s*\n))+)_(?!\w)/g, '$1')
    .replace(/`+/g, '');
  return oneLine(text).replace(/\uE000(\d+)\uE001/g, (held, i) => addresses[Number(i)] ?? held);
}
