import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAuditView } from '@/lib/map/auditQuery';
import {
  auditBackHref,
  auditCompleteFrom,
  auditEventHref,
  auditJumpRuns,
  auditTimeline,
  auditTraceHref,
  auditTraceLogView,
} from '@/lib/map/auditTraceView';
import type { AuditTarget, AuditTrace, AuditTraceEvent, AuditTraceJump } from '@/types';

const at = (time: string, day = '2026-12-31') => `${day}T${time}.000Z`;
const A: AuditTarget = { kind: 'system', label: 'J160318' };
const B: AuditTarget = { kind: 'system', label: 'J235410' };
const SIG: AuditTarget = { kind: 'signature', label: 'HJK-331' };

let nextId = 1;
const event = (over: Partial<AuditTraceEvent> = {}): AuditTraceEvent => ({
  subjectType: 'connection',
  subjectId: '5',
  action: 'changed',
  verb: 'Changed',
  noun: 'connection',
  targets: [A, B],
  changes: [],
  note: null,
  systemIds: ['10', '11'],
  id: String(nextId++),
  occurredAt: at('20:00:00'),
  kind: 'connection.update',
  source: 'pilot',
  relation: 'own',
  ...over,
});

const jump = (iso: string): AuditTraceJump => ({
  at: iso,
  massKg: 100,
  shipName: null,
  pilot: null,
});

const trace = (
  subject: Partial<AuditTrace['subject']>,
  events: AuditTraceEvent[],
  summary: Partial<AuditTrace['summary']> = {},
) => ({
  subject: { type: 'connection' as const, id: '5', targets: [A, B], ...subject },
  summary: {
    status: 'ended' as const,
    isHidden: false,
    born: { at: at('19:00:00'), eventId: null },
    died: { at: at('21:00:00'), eventId: null },
    livedMs: null,
    changes: 0,
    ...summary,
  },
  events,
  now: at('23:00:00'),
});

afterEach(() => vi.unstubAllEnvs());

describe('addresses', () => {
  it('names the trace of what has a lifespan, and nothing for the rest', () => {
    expect(auditTraceHref('7', { type: 'note', id: '3' })).toBe('/map/7/audit/trace/note/3');
    expect(auditTraceHref('7', { type: 'map', id: null })).toBeNull();
    expect(auditTraceHref('7', { type: 'signature', id: null })).toBeNull();
  });

  it.each([
    '',
    'range=30d',
    'q=&range=all&sort=asc&group=off&event=42',
    'q=actor%3A%22Sable+Rourke%22+%26%3D%25&from=2026-12-01T00%3A00%3A00.000Z&to=2026-12-02T00%3A00%3A00.000Z&zoomed=30d',
  ])('leads from a trace back to the log as it was: %s', (search) => {
    const { view } = parseAuditView(new URLSearchParams(search));
    for (const tz of ['eve', 'local'] as const) {
      const href = auditTraceHref('7', { type: 'system', id: '3' }, { ...view, tz })!;
      const trace = new URL(href, 'http://test').searchParams;
      expect(trace.get('tz')).toBe(tz === 'local' ? tz : null);
      // The zone was switched on the trace.
      const other = tz === 'eve' ? 'local' : 'eve';
      const back = new URL(auditBackHref('7', trace.get('log'), other), 'http://test');
      expect(back.pathname).toBe('/map/7/audit');
      expect(parseAuditView(back.searchParams)).toEqual({
        view: { ...view, tz: other },
        errors: [],
      });
    }
  });

  it('leads back to the defaults where the view cannot be read', () => {
    expect(auditBackHref('7', null, 'eve')).toBe('/map/7/audit');
    expect(auditBackHref('7', 'range=5y&event=x', 'eve')).toBe('/map/7/audit');
  });

  it('opens an event in the log, whoever made it', () => {
    const url = new URL(
      auditEventHref('7', { id: '42', occurredAt: at('20:00:00') }, 'eve'),
      'http://test',
    );
    expect(url.pathname).toBe('/map/7/audit');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: '',
      from: at('19:55:00'),
      to: at('20:05:00'),
      event: '42',
    });
  });
});

describe('auditTraceLogView', () => {
  const queryOf = (...args: Parameters<typeof trace>) => auditTraceLogView(trace(...args)).q;
  const signature = { subjectType: 'signature' as const, targets: [SIG, A], systemIds: ['10'] };

  it('finds a connection by both its names, or by either end once more is included', () => {
    expect(queryOf({}, [event()])).toBe('type:connection J160318 J235410');
    expect(queryOf({}, [event(), event({ ...signature, relation: 'signature' })])).toBe(
      'type:connection type:signature system:J160318 system:J235410',
    );
    expect(queryOf({}, [event(), event({ relation: 'nearby' })])).toBe(
      'system:J160318 system:J235410',
    );
  });

  it('finds a signature by every ID it had', () => {
    const renamed: AuditTarget = { kind: 'signature', label: 'HJK-332' };
    expect(
      queryOf({ type: 'signature', targets: [renamed, A] }, [
        event(signature),
        event({ ...signature, targets: [renamed, A] }),
      ]),
    ).toBe('type:signature system:J160318 sig:HJK-332 sig:HJK-331');
  });

  it('leaves out a filter that an event without a name would fail', () => {
    const unnamed = { ...signature, systemIds: [] };
    const unknown: AuditTarget[] = [
      { kind: 'signature', label: 'unknown signature' },
      { kind: 'system', label: 'unknown system' },
    ];
    expect(
      queryOf({ type: 'signature', targets: [SIG, A] }, [
        event(signature),
        event({ ...unnamed, targets: unknown }),
      ]),
    ).toBe('type:signature');
  });

  it('covers the life and every event, up to now while it goes on', () => {
    const before = event({ occurredAt: at('18:00:00') });
    expect(auditTraceLogView(trace({}, [before, event()])).range).toEqual({
      from: at('18:00:00'),
      to: at('21:00:00'),
    });
    expect(auditTraceLogView(trace({}, [], { status: 'alive', died: null })).range).toEqual({
      from: at('19:00:00'),
      to: at('23:00:00'),
    });
    expect(
      auditTraceLogView(trace({}, [event()], { status: 'lost', born: null, died: null })).range,
    ).toEqual({ from: at('20:00:00'), to: at('20:00:00') });
  });
});

describe('auditJumpRuns', () => {
  it('gathers jumps up to a pause, and marks only the first run as partial', () => {
    const runs = auditJumpRuns([at('09:00:00'), at('09:15:00'), at('09:30:01')].map(jump), true);
    expect(runs).toMatchObject([
      { from: at('09:00:00'), to: at('09:15:00'), massKg: 200, isPartial: true },
      { from: at('09:30:01'), to: at('09:30:01'), massKg: 100, isPartial: false },
    ]);
  });
});

describe('auditCompleteFrom', () => {
  const scanned = event({ occurredAt: at('10:00:00'), relation: 'signature' });
  const nearby = event({ occurredAt: at('20:30:00'), relation: 'nearby' });
  const from = (
    events: AuditTraceEvent[],
    {
      includesNearby = true,
      isNearbyCapped = false,
      ...subject
    }: {
      includesNearby?: boolean;
      isNearbyCapped?: boolean;
      type?: 'system';
    } = {},
  ) => auditCompleteFrom({ ...trace(subject, events), isNearbyCapped }, includesNearby);

  it('is where a connection begins once its systems are included, even if they were quiet', () => {
    expect(from([scanned, event()])).toBe(at('19:00:00'));
    expect(from([scanned, event(), nearby])).toBe(at('19:00:00'));
    expect(from([scanned, event({ occurredAt: at('18:30:00') })])).toBe(at('18:30:00'));
  });

  it('goes by what the trace holds while the next one is pending', () => {
    expect(from([scanned, event()], { includesNearby: false })).toBeNull();
    expect(from([scanned, event(), nearby], { includesNearby: false })).toBe(at('19:00:00'));
  });

  it('is the oldest nearby event kept of a capped list, and null for all of a system', () => {
    expect(from([scanned, event(), nearby], { isNearbyCapped: true })).toBe(at('20:30:00'));
    expect(from([event(), nearby], { type: 'system' })).toBeNull();
    expect(from([event(), nearby], { type: 'system', isNearbyCapped: true })).toBe(at('20:30:00'));
  });
});

describe('auditTimeline', () => {
  const kinds = (...args: Parameters<typeof auditTimeline>) =>
    auditTimeline(...args).map((item) =>
      item.kind === 'day'
        ? item.date
        : item.kind === 'quiet'
          ? `${item.ms / 60_000}m${item.isOpen ? ' since' : ''}`
          : item.kind,
    );

  it('collapses long pauses, measured from the end of a run of jumps', () => {
    const runs = auditJumpRuns([at('09:02:00'), at('09:12:00')].map(jump), false);
    const events = [
      event({ occurredAt: at('08:10:00') }),
      event({ occurredAt: at('09:05:00') }),
      event({ occurredAt: at('10:12:00') }),
      event({ occurredAt: at('11:11:59') }),
    ];
    expect(kinds(events, runs, 'eve', null, null)).toEqual([
      '2026-12-31',
      'event',
      'jumps',
      'event',
      '60m',
      'event',
      'event',
    ]);
    expect(kinds(events.slice(0, 1), [], 'eve', at('10:10:00'), null).at(-1)).toBe('120m since');
    expect(kinds([], [], 'eve', at('10:10:00'), null)).toEqual([]);
  });

  it('claims no pause that begins where events can be missing', () => {
    const events = [
      event({ occurredAt: at('08:00:00', '2026-12-01') }),
      event({ occurredAt: at('08:00:00', '2026-12-20') }),
      event({ occurredAt: at('08:00:00') }),
      event({ occurredAt: at('10:00:00') }),
    ];
    const shown = (completeFrom: string | null) =>
      kinds(events, [], 'eve', at('13:00:00'), completeFrom).filter((kind) => kind.includes('m'));
    expect(shown(at('08:00:00'))).toEqual(['120m', '180m since']);
    expect(shown(null)).toEqual(['27360m', '15840m', '120m', '180m since']);
  });

  it('heads each day of the selected zone', () => {
    vi.stubEnv('TZ', 'Etc/GMT-2');
    const events = [
      event({ occurredAt: at('21:30:00', '2026-12-30') }),
      event({ occurredAt: at('22:15:00', '2026-12-30') }),
    ];
    expect(kinds(events, [], 'eve', null, null)).toEqual(['2026-12-30', 'event', 'event']);
    expect(kinds(events, [], 'local', null, null)).toEqual([
      '2026-12-30',
      'event',
      '2026-12-31',
      'event',
    ]);
  });
});
