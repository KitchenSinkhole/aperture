import { sql, type SQL } from 'drizzle-orm';
import { apMapEvent } from '@/db/schema';
import {
  mapEventPayloadSchema,
  type MapEventKind,
  type MapEventPayload,
} from '@/lib/realtime/protocol';
import type { AuditPrev } from '@/types';

// No `import 'server-only'`: the audit backfill runs this under bare tsx.

type JsonObject = Record<string, unknown>;

/** Signature-body fields later code added, absent from older payloads. */
const SIGNATURE_BODY_FILL: JsonObject = {
  groupKey: null,
  classKind: null,
  activityOverride: null,
  wormholeCode: null,
  eolStage: 'none',
  createdAt: '',
  updatedAt: '',
};

/** Placeholders for required fields a kind did not carry when it was first emitted. */
const FILL: Partial<Record<MapEventKind, JsonObject>> = {
  'system.added': {
    intelNotes: null,
    staticTypeIds: [],
    tradeHub: null,
    lockedByCharacterId: null,
    lockedByName: null,
    rallyAt: null,
  },
  'connection.create': {
    eolStage: 'none',
    isStatic: false,
    sourceBubbled: false,
    targetBubbled: false,
  },
  'signature.create': SIGNATURE_BODY_FILL,
};

const SYSTEM_EDIT_FIELDS = ['status', 'alias', 'tag', 'intelNotes', 'locked'];

/**
 * Validate a payload read back from `ap_map_event`, whose shape is the one current
 * when it was written. Null when it cannot be read as any known event.
 *
 * Required fields the stored payload lacks come back as placeholders: enough for
 * `describeAuditEvent`, which renders none of them, but not facts about the event.
 *
 * `prev` is the row's `audit.prev`. Edits and drags used to emit `rallyAt: null`
 * without touching the system's rally, so a null `rallyAt` beside anything else is an
 * edit only when its previous value was recorded, and otherwise says nothing about the
 * rally. A rally that was set is always an edit.
 */
export function parseStoredMapEvent(
  stored: unknown,
  prev?: AuditPrev | null,
): MapEventPayload | null {
  if (!isObject(stored)) return null;
  const { rallyAt, ...withoutRally } = stored;
  const isStrayRally =
    stored.kind === 'system.updated' &&
    rallyAt === null &&
    prev?.rally === undefined &&
    [...SYSTEM_EDIT_FIELDS, 'positionX', 'positionY'].some((key) => key in stored);
  const payload = isStrayRally ? withoutRally : stored;

  const current = mapEventPayloadSchema.safeParse(payload);
  if (current.success) return current.data;

  const { snapshot, ...rest } = { ...FILL[stored.kind as MapEventKind], ...payload } as JsonObject;
  // Statics were once bare labels.
  if (Array.isArray(rest.statics) && !rest.statics.every(isObject)) rest.statics = [];
  if (isObject(snapshot)) {
    const filled = mapEventPayloadSchema.safeParse({
      ...rest,
      snapshot: { ...SIGNATURE_BODY_FILL, ...snapshot },
    });
    if (filled.success) return filled.data;
  }
  return mapEventPayloadSchema.safeParse(rest).data ?? null;
}

/**
 * SQL condition, never null, for a canvas drag: the rows for which
 * `describeAuditEvent` returns null. A `title` rides every note update and an old
 * drag carries a null `rallyAt`, so neither makes a row more than a drag on its own.
 * Uses `jsonb_exists*` because the driver reads `?` as a placeholder.
 */
export const isPositionOnlyEvent: SQL = sql`((
  (${apMapEvent.kind} = 'system.updated'
    and not jsonb_exists_any(${apMapEvent.payload}, array['status','alias','tag','intelNotes','locked'])
    and ${apMapEvent.payload} ->> 'rallyAt' is null
    and ${apMapEvent.audit} #> '{prev,rally}' is null)
  or (${apMapEvent.kind} = 'note.updated'
    and not jsonb_exists_any(${apMapEvent.payload}, array['content','severity','locked'])
    and ${apMapEvent.audit} #> '{prev,title}' is null)
) and jsonb_exists_any(${apMapEvent.payload}, array['positionX','positionY'])) is true`;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
