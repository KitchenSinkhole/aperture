import type { Route } from 'next';
import { UNKNOWN_SIGNATURE, UNKNOWN_SYSTEM } from '@/lib/map/auditDescribe';
import {
  AUDIT_DEFAULT_PRESET,
  parseAuditView,
  serializeAuditQuery,
  serializeAuditView,
} from '@/lib/map/auditQuery';
import { auditClock, auditSpanAround } from '@/lib/map/auditTime';
import type {
  AuditFilter,
  AuditRange,
  AuditSubjectType,
  AuditTarget,
  AuditTrace,
  AuditTraceEvent,
  AuditTraceJump,
  AuditTraceType,
  AuditView,
} from '@/types';

type Zone = AuditView['tz'];

/** Jumps with no longer pause between them are shown as one. */
const JUMP_RUN_PAUSE_MS = 15 * 60_000;

/** The shortest time without an event that the timeline points out. */
const QUIET_MS = 60 * 60_000;

const TRACED: ReadonlySet<AuditSubjectType> = new Set<AuditTraceType>([
  'system',
  'connection',
  'signature',
  'note',
]);

const withSearch = (path: string, search: URLSearchParams) =>
  (search.size > 0 ? `${path}?${search}` : path) as Route;

/**
 * The address of an entity's lifespan, or null for a subject that has none. Opened from the
 * log, it carries the log's view in `log`, for the way back.
 */
export function auditTraceHref(
  mapId: string,
  subject: { type: AuditSubjectType; id: string | null },
  from?: AuditView,
): Route | null {
  if (subject.id === null || !TRACED.has(subject.type)) return null;
  const search = new URLSearchParams();
  if (from) {
    if (from.tz === 'local') search.set('tz', from.tz);
    // The zone can be switched on the way, so only the trace's own counts.
    const log = serializeAuditView({ ...from, tz: 'eve' }).toString();
    if (log) search.set('log', log);
  }
  return withSearch(`/map/${mapId}/audit/trace/${subject.type}/${subject.id}`, search);
}

/** The address of the log as it was left for a trace, from the `log` parameter of that. */
export function auditBackHref(mapId: string, log: string | null, tz: Zone): Route {
  return auditLogHref(mapId, { ...parseAuditView(new URLSearchParams(log ?? '')).view, tz });
}

/** The address of the log, at its defaults apart from what is given. */
export function auditLogHref(mapId: string, view: Partial<AuditView> & { q: string }): Route {
  return withSearch(
    `/map/${mapId}/audit`,
    serializeAuditView({
      range: { preset: AUDIT_DEFAULT_PRESET },
      sort: 'desc',
      tz: 'eve',
      group: true,
      event: null,
      ...view,
    }),
  );
}

/** The log around one event, whatever made it, with its details open. */
export function auditEventHref(
  mapId: string,
  event: { id: string; occurredAt: string },
  tz: Zone,
): Route {
  return auditLogHref(mapId, {
    q: '',
    range: auditSpanAround(event.occurredAt, 5),
    tz,
    event: event.id,
  });
}

const isKnown = ({ label }: AuditTarget): boolean =>
  label !== UNKNOWN_SYSTEM && label !== UNKNOWN_SIGNATURE && label.trim() !== '';

const labelsOf = (kind: AuditTarget['kind'], targets: AuditTarget[]): string[] => [
  ...new Set(targets.filter((target) => target.kind === kind).map(({ label }) => label)),
];

/**
 * The narrowest query and range of the log that still find every event of a trace. No
 * filter selects one entity, so they can find others too. A filter that some event of the
 * trace would fail, because it was stored without a name or under another, is left out.
 */
export function auditTraceLogView(
  trace: Pick<AuditTrace, 'subject' | 'summary' | 'events'> & { now: string },
): { q: string; range: AuditRange } {
  const { subject, summary, events } = trace;
  const filters: AuditFilter[] = [];
  const text: string[] = [];
  const add = (key: 'system' | 'sig', values: string[]) =>
    filters.push(...values.map((value) => ({ key, value, exclude: false })));

  if (!events.some(({ relation }) => relation === 'nearby')) {
    for (const value of new Set([subject.type, ...events.map((event) => event.subjectType)])) {
      filters.push({ key: 'type', value, exclude: false });
    }
  }

  const ownTargets = events.flatMap(({ relation, targets }) =>
    relation === 'own' ? [targets] : [],
  );
  const areNamed = [subject.targets, ...ownTargets].every((targets) => targets.every(isKnown));
  const systems = labelsOf('system', subject.targets);
  if (subject.type === 'connection' && areNamed && ownTargets.length === events.length) {
    // Two `system:` filters mean either end. The text of a connection's event names both.
    text.push(...systems);
  } else if (
    subject.targets.every(isKnown) &&
    events.every(({ systemIds }) => systemIds.length > 0)
  ) {
    add('system', systems);
  }
  if (subject.type === 'signature' && areNamed) {
    // Its ID can have been edited.
    add('sig', labelsOf('signature', [subject.targets, ...ownTargets].flat()));
  }
  if (subject.type === 'note' && areNamed) {
    const titles = labelsOf('title', [subject.targets, ...ownTargets].flat());
    if (titles.length === 1) text.push(...titles);
  }

  const times = [
    summary.born?.at,
    summary.died?.at,
    summary.status === 'alive' ? trace.now : undefined,
    events[0]?.occurredAt,
    events.at(-1)?.occurredAt,
  ]
    .filter((at) => at !== undefined)
    .toSorted();
  return {
    q: serializeAuditQuery({ filters, text }),
    range: { from: times[0] ?? trace.now, to: times.at(-1) ?? trace.now },
  };
}

/** Jumps with only short pauses between them. */
export type AuditJumpRun = {
  /** ISO instants of the first and the last jump. */
  from: string;
  to: string;
  jumps: AuditTraceJump[];
  massKg: number;
  /** Jumps before the first one can be missing. */
  isPartial: boolean;
};

/** Gather jumps, given oldest first, into runs. `isCapped` when older ones can be missing. */
export function auditJumpRuns(jumps: AuditTraceJump[], isCapped: boolean): AuditJumpRun[] {
  const runs: AuditJumpRun[] = [];
  for (const jump of jumps) {
    const run = runs.at(-1);
    if (run && Date.parse(jump.at) - Date.parse(run.to) <= JUMP_RUN_PAUSE_MS) {
      run.to = jump.at;
      run.jumps.push(jump);
      run.massKg += jump.massKg;
    } else {
      runs.push({
        from: jump.at,
        to: jump.at,
        jumps: [jump],
        massKg: jump.massKg,
        isPartial: isCapped && runs.length === 0,
      });
    }
  }
  return runs;
}

export type AuditTimelineItem =
  | { kind: 'event'; event: AuditTraceEvent }
  | { kind: 'jumps'; run: AuditJumpRun }
  /** The date of what follows, as `2026-12-31`. */
  | { kind: 'day'; date: string }
  /** Nothing happened for this long. `isOpen` when nothing has since either. */
  | { kind: 'quiet'; ms: number; isOpen: boolean };

/**
 * From when on a trace holds all that it is asked to show, null when that is always. Nearby
 * events of a connection are read from its beginning, but a signature linked to it can have
 * been scanned long before.
 */
export function auditCompleteFrom(
  {
    subject,
    summary,
    events,
    isNearbyCapped,
  }: Pick<AuditTrace, 'subject' | 'summary' | 'events' | 'isNearbyCapped'>,
  includesNearby: boolean,
): string | null {
  const oldest = (relation: AuditTraceEvent['relation']) =>
    events.find((event) => event.relation === relation)?.occurredAt;
  const oldestNearby = oldest('nearby');
  if (isNearbyCapped && oldestNearby) return oldestNearby;
  if (subject.type !== 'connection' || !(includesNearby || oldestNearby)) return null;
  const begun = [summary.born?.at, oldest('own')].filter((at) => at !== undefined);
  return begun.toSorted()[0] ?? null;
}

/**
 * Events and jump runs in one list, oldest first, with a heading where the day of the zone
 * changes and the long pauses between. `until` is the present for a life that goes on. No
 * pause is claimed that begins before `completeFrom`, where events can be missing.
 */
export function auditTimeline(
  events: AuditTraceEvent[],
  runs: AuditJumpRun[],
  tz: Zone,
  until: string | null,
  completeFrom: string | null,
): AuditTimelineItem[] {
  const knownFrom = completeFrom === null ? 0 : Date.parse(completeFrom);
  const entries = [
    ...events.map((event) => ({
      from: event.occurredAt,
      to: event.occurredAt,
      item: { kind: 'event' as const, event },
    })),
    ...runs.map((run) => ({ from: run.from, to: run.to, item: { kind: 'jumps' as const, run } })),
  ].toSorted((a, b) => Date.parse(a.from) - Date.parse(b.from));

  const items: AuditTimelineItem[] = [];
  let day: string | null = null;
  // A run can go on past the events after its first jump.
  let busyUntil: number | null = null;
  const addQuiet = (next: string, isOpen: boolean) => {
    if (busyUntil === null || busyUntil < knownFrom) return;
    const ms = Date.parse(next) - busyUntil;
    if (ms >= QUIET_MS) items.push({ kind: 'quiet', ms, isOpen });
  };
  for (const { from, to, item } of entries) {
    addQuiet(from, false);
    const { date } = auditClock(from, tz);
    if (date !== day) items.push({ kind: 'day', date });
    day = date;
    items.push(item);
    busyUntil = Math.max(busyUntil ?? 0, Date.parse(to));
  }
  if (until !== null) addQuiet(until, true);
  return items;
}
