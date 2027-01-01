import type React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AuditLogActor,
  AuditTarget,
  AuditTrace as Trace,
  AuditTraceConnection,
  AuditTraceEvent,
  AuditTraceType,
} from '@/types';

// Next.js makes `useSearchParams` follow `history` calls; so does this stand-in.
vi.mock('next/navigation', async () => {
  const { useMemo, useSyncExternalStore } = await import('react');
  const subscribe = (notify: () => void) => {
    const methods = ['pushState', 'replaceState'] as const;
    const originals = methods.map((name) => window.history[name]);
    methods.forEach((name, i) => {
      window.history[name] = (...args) => {
        originals[i]!.apply(window.history, args);
        notify();
      };
    });
    return () => methods.forEach((name, i) => (window.history[name] = originals[i]!));
  };
  return {
    useSearchParams: () => {
      const read = () => window.location.search;
      const search = useSyncExternalStore(subscribe, read, read);
      return useMemo(() => new URLSearchParams(search), [search]);
    },
  };
});
vi.mock('next/link', async () => {
  const { createElement } = await import('react');
  return {
    default: ({ href, children }: { href: string; children?: React.ReactNode }) =>
      createElement('a', { href }, children),
  };
});

import { AuditTrace } from '@/components/audit/AuditTrace';
import { parseAuditView } from '@/lib/map/auditQuery';

const DAY = '2026-12-31';
const at = (time: string) => `${DAY}T${time}.000Z`;
const A: AuditTarget = { kind: 'system', label: 'J160318' };
const B: AuditTarget = { kind: 'system', label: 'J235410' };
const MIRA: AuditLogActor = {
  mainId: '1',
  mainName: 'Mira Tennant',
  actingId: '2',
  actingName: 'Mira Alt',
};
const DORN: AuditLogActor = {
  mainId: '3',
  mainName: 'Dorn Hallix',
  actingId: '3',
  actingName: 'Dorn Hallix',
};

let nextId = 1;
const event = (time: string, over: Partial<AuditTraceEvent> = {}): AuditTraceEvent => ({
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
  occurredAt: at(time),
  kind: 'connection.update',
  source: 'pilot',
  actor: MIRA,
  relation: 'own',
  ...over,
});

const created = event('08:00:00', { action: 'added', verb: 'Added' });
const reduced = event('09:12:00', {
  changes: [{ key: 'mass', label: 'mass', from: 'fresh', to: 'reduced' }],
});
const linked = event('08:01:00', {
  subjectType: 'signature',
  subjectId: '6',
  noun: 'signature',
  targets: [{ kind: 'signature', label: 'HJK-331' }, A],
  relation: 'signature',
});
const removed = event('18:00:00', { action: 'removed', verb: 'Removed', actor: DORN });

const connection: AuditTraceConnection = {
  cause: 'rolled',
  isStatic: true,
  wormholeCode: 'H296',
  lanes: {
    mass: [
      { value: null, from: at('08:00:00'), to: at('09:12:00') },
      { value: 'reduced', from: at('09:12:00'), to: at('18:00:00') },
    ],
    eol: [{ value: { stage: 'eol', isEstimated: true }, from: at('08:00:00'), to: at('18:00:00') }],
    rolling: [{ value: false, from: at('08:00:00'), to: at('18:00:00') }],
  },
  jumps: [
    { at: at('12:00:00'), massKg: 300_000_000, shipName: 'Megathron', pilot: MIRA },
    { at: at('12:05:00'), massKg: 200_000_000, shipName: 'Megathron', pilot: MIRA },
  ],
  isJumpListCapped: false,
};

type Data = Trace & { now: string; actorsHidden?: true };
const ENDED: Data = {
  subject: { type: 'connection', id: '5', targets: [A, B] },
  summary: {
    status: 'ended',
    isHidden: false,
    born: { at: created.occurredAt, eventId: created.id },
    died: { at: removed.occurredAt, eventId: removed.id },
    livedMs: 10 * 3_600_000,
    changes: 4,
  },
  events: [created, linked, reduced, removed],
  isNearbyCapped: false,
  stints: [],
  connection,
  people: [
    { who: 'pilot', mainId: '1', mainName: 'Mira Tennant', changes: 3, jumps: 2 },
    { who: 'pilot', mainId: '3', mainName: 'Dorn Hallix', changes: 1, jumps: 0 },
  ],
  now: at('20:00:00'),
};
const ALIVE: Data = {
  ...ENDED,
  summary: { ...ENDED.summary, status: 'alive', died: null },
  events: [created, linked, reduced],
  connection: { ...connection, cause: null },
};
const withConnection = (data: Data, over: Partial<AuditTraceConnection>): Data => ({
  ...data,
  connection: { ...data.connection!, ...over },
});

let requests: string[];
let answer: (params: URLSearchParams) => unknown;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  requests = [];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    return { json: async () => answer(new URL(url, 'http://test').searchParams) };
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

async function open(data: Data, { search = '', type = 'connection' as AuditTraceType } = {}) {
  answer = () => ({ ok: true, data });
  window.history.replaceState(null, '', `/map/7/audit/trace/${type}/5${search}`);
  await act(async () =>
    root.render(<AuditTrace mapId="7" mapName="Home chain" type={type} subjectId="5" />),
  );
}

const text = () => container.textContent ?? '';
const tile = (title: string) => {
  const dt = [...container.querySelectorAll('dt')].find((el) => el.textContent === title);
  return dt && dt.parentElement!.textContent!.slice(title.length);
};
const lane = (name: string) =>
  [...container.querySelectorAll('section[aria-label="State over its life"] span')].find(
    (el) => el.textContent === name,
  )?.nextElementSibling?.textContent;
const markers = (kind: string) => container.querySelectorAll(`[data-marker="${kind}"]`).length;
const card = (title: string) =>
  [...container.querySelectorAll('aside section')].find(
    (el) => el.querySelector('h2')?.textContent === title,
  );
const toggle = (label: string) =>
  [...container.querySelectorAll('label')]
    .find((el) => el.textContent === label)
    ?.querySelector('input');
const flip = (label: string) => act(async () => toggle(label)!.click());
async function click(label: string) {
  const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  await act(async () => button!.click());
}

describe('AuditTrace', () => {
  it('tells the life of a collapsed connection', async () => {
    await open(ENDED);
    expect(requests).toEqual(['/api/map/7/audit/trace?type=connection&id=5']);
    expect(container.querySelector('h1')!.textContent).toBe('J160318 ↔ J235410');
    expect(tile('Born')).toBe('2026-12-31 08:00:00by Mira Tennant');
    expect(tile('Died')).toBe('2026-12-31 18:00:00by Dorn Hallix');
    expect(tile('Lived')).toBe('10h 0m');
    expect(tile('Cause of death')).toBe('rolledmass reduced, EOL ~4h, estimated, rolling off');
    expect(tile('Changes')).toBe('4 events2 pilots');
    expect(tile('Jumps')).toBe('2 jumps500 kt logged');
    expect(lane('Mass')).toBe('unknownreduced');
    expect(lane('EOL')).toBe('~4h, estimated');
    expect(markers('jumps')).toBe(1);
    expect(markers('change')).toBe(4);

    const timeline = container.querySelector('section[aria-label="Timeline"]')!.textContent;
    expect(timeline).toContain('December 31, 2026');
    expect(timeline).toContain('Mira Tennant as Mira Altmassfresh→reduced');
    expect(timeline).toContain('linked signature');
    expect(timeline).toContain('2 jumps, 500 ktMira Tennant ×2 in Megathronmass log');
    expect(timeline).toContain('1h 11m with no changes');
    expect(timeline).toContain('5h 55m with no changes');
    expect(card('Who touched it')!.textContent).toContain('Mira Tennant3 changes, 2 jumps');
  });

  it('tells deleted pilots from automation', async () => {
    const none = { mainId: null, mainName: null, jumps: 0 };
    await open({
      ...ENDED,
      events: [created, linked, { ...reduced, actor: null }, { ...removed, actor: null }],
      people: [
        ...ENDED.people!.slice(0, 1),
        { ...none, who: 'deleted', changes: 2 },
        { ...none, who: 'automation', changes: 1 },
      ],
    });
    expect(tile('Died')).toBe('2026-12-31 18:00:00by a deleted pilot');
    expect(tile('Changes')).toBe('4 events1 pilot, deleted pilots and automation');
    expect(card('Who touched it')!.textContent).toContain('Deleted pilots2 changes');
    expect(container.querySelector('section[aria-label="Timeline"]')!.textContent).toContain(
      'Deleted pilot',
    );
  });

  it('reads again for each toggle, and keeps them in the URL', async () => {
    await open(ENDED, { search: '?signatures=off' });
    expect(toggle('Signatures linked to this connection')!.checked).toBe(false);
    await flip('Everything in both end systems');
    await flip('Signatures linked to this connection');
    expect(requests.map((url) => url.split('id=5')[1])).toEqual([
      '&signatures=off',
      '&signatures=off&nearby=on',
      '&nearby=on',
    ]);
    expect(window.location.search).toBe('?nearby=on');

    // The jumps are already there.
    await flip('Jumps from the mass log');
    await click('Local');
    expect(requests).toHaveLength(3);
    expect(window.location.search).toBe('?nearby=on&jumps=off&tz=local');
    expect(text()).not.toContain('mass log2');
    expect(text()).not.toContain('in Megathron');
  });

  it('keeps what it shows while the next answer is pending, and reports a failure', async () => {
    await open(ENDED);
    answer = () => new Promise(() => {});
    await flip('Everything in both end systems');
    expect(text()).toContain('Who touched it');
    expect(card('Include in this trace')!.textContent).toContain('Loading…');

    answer = () => ({ ok: false, error: 'Nothing to trace.' });
    await flip('Everything in both end systems');
    expect(text()).toContain('Nothing to trace.');
    expect(text()).not.toContain('Who touched it');
    answer = () => ({ ok: true, data: ENDED });
    await click('Try again');
    expect(text()).toContain('Who touched it');
  });

  it('says that the trace failed to load when there is no answer', async () => {
    answer = () => Promise.reject(new Error('offline'));
    await act(async () =>
      root.render(<AuditTrace mapId="7" mapName="Home chain" type="connection" subjectId="5" />),
    );
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(
      'Failed to load this lifespan.',
    );
  });

  it('claims no pause before a connection began once its systems are included', async () => {
    const scanned = { ...linked, occurredAt: at('02:00:00') };
    const early = { ...ENDED, events: [scanned, created, reduced, removed] };
    const pauses = () => [...container.querySelectorAll('li p')].map((el) => el.textContent);
    await open(early);
    expect(pauses()).toEqual([
      '6h 0m with no changes',
      '1h 12m with no changes',
      '2h 48m with no changes',
      '5h 55m with no changes',
    ]);

    // The answer does not hold what happened there before the connection began.
    await flip('Everything in both end systems');
    expect(pauses()).toEqual([
      '1h 12m with no changes',
      '2h 48m with no changes',
      '5h 55m with no changes',
    ]);
  });

  it('does not claim that a birth the log lacks is recorded nowhere', async () => {
    const born = { at: at('08:00:00'), eventId: null };
    await open({ ...ENDED, summary: { ...ENDED.summary, born }, events: [reduced, removed] });
    expect(tile('Born')).toBe('2026-12-31 08:00:00No event of its birth was found in the log.');
  });

  it('leads back to the view of the log it was opened from, also after a toggle', async () => {
    const back = () =>
      [...container.querySelectorAll('a')].find((a) => a.textContent === 'Audit log')!.search;
    await open(ENDED, { search: '?log=range%3D30d%26q%3Dtype%253Aconnection' });
    await flip('Jumps from the mass log');
    expect(Object.fromEntries(new URLSearchParams(back()))).toEqual({
      range: '30d',
      q: 'type:connection',
    });
    await open(ENDED);
    expect(back()).toBe('');
  });

  it('opens its events in the log, automation included', async () => {
    await open(ENDED, { search: '?tz=local' });
    const link = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Open these 4 events in the log',
    )!;
    const url = new URL(link.href);
    expect(url.pathname).toBe('/map/7/audit');
    const { view, errors } = parseAuditView(url.searchParams);
    expect(errors).toEqual([]);
    expect(view).toMatchObject({
      q: 'type:connection type:signature system:J160318 system:J235410',
      range: { from: at('08:00:00'), to: at('18:00:00') },
      tz: 'local',
    });
  });

  it('tells jumps that are unknown, hidden, none or only the newest apart', async () => {
    await open(withConnection(ENDED, { jumps: null }));
    expect(tile('Jumps')).toBe('not recordedNone were stored when it was removed.');
    expect(lane('Jumps')).toBe('not recorded');
    expect(markers('jumps')).toBe(0);

    act(() => root.unmount());
    root = createRoot(container);
    await open(withConnection(ENDED, { jumps: [] }));
    expect(tile('Jumps')).toBe('none logged');

    act(() => root.unmount());
    root = createRoot(container);
    await open(withConnection(ENDED, { isJumpListCapped: true }));
    expect(tile('Jumps')).toBe('At least 2 jumpsat least 500 kt; older jumps may be missing');
    expect(text()).toContain('2+ jumps, at least 500 kt');
    expect(card('Who touched it')!.textContent).toContain('2+ jumps');
  });

  it('names no pilot and gives no jump while Blackout hides them', async () => {
    const hidden = { ...connection, jumps: undefined, isJumpListCapped: undefined };
    const events = ENDED.events.map((row) => ({ ...row, actor: undefined }));
    await open({
      ...ENDED,
      people: undefined,
      events,
      connection: { ...hidden, jumpsHidden: true },
      actorsHidden: true,
    });
    expect(text()).toContain('Blackout is in effect.');
    expect(tile('Jumps')).toBe('hidden during Blackout');
    expect(lane('Jumps')).toBe('hidden during Blackout');
    expect(markers('jumps')).toBe(0);
    expect(tile('Born')).toBe('2026-12-31 08:00:00by a hidden pilot');
    expect(tile('Changes')).toBe('4 events');
    expect(card('Who touched it')).toBeUndefined();
    expect(toggle('Jumps from the mass log')).toBeUndefined();
    expect(text()).not.toMatch(/Mira|Dorn|kt/);
  });

  it('does not call a hidden, lost or living connection collapsed', async () => {
    await open({ ...ALIVE, summary: { ...ALIVE.summary, isHidden: true } });
    expect(tile('Died')).toBe(
      'HiddenLeft the map when a system at its end was removed. The connection itself was not.',
    );
    expect(tile('Cause of death')).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(container);
    await open({
      ...withConnection(ALIVE, { jumps: null }),
      summary: { ...ALIVE.summary, status: 'lost', livedMs: null },
    });
    expect(tile('Died')).toBe('At an unknown timeIt is gone, but no event says when.');
    expect(tile('Lived')).toBe('Unknown');
    expect(tile('Cause of death')).toContain('not recorded');
    expect(text()).not.toContain('with no changes since');

    act(() => root.unmount());
    root = createRoot(container);
    await open(ALIVE);
    expect(tile('Died')).toBe('Alivestill on the map');
    expect(text()).toContain('7h 55m with no changes since');
    expect(tile('Cause of death')).toBeUndefined();
  });

  it('shows the stays of a system and says when older events are left out', async () => {
    const own = event('08:00:00', { subjectType: 'system', targets: [A] });
    await open(
      {
        ...ALIVE,
        subject: { type: 'system', id: '5', targets: [A] },
        events: [own, event('09:00:00', { relation: 'nearby' })],
        isNearbyCapped: true,
        connection: null,
        stints: [
          { from: null, to: at('07:00:00') },
          { from: at('08:00:00'), to: null },
        ],
      },
      { type: 'system' },
    );
    expect(tile('Lived')).toBe('10h 0mover 2 stays');
    expect(tile('Cause of death')).toBeUndefined();
    expect(tile('Jumps')).toBeUndefined();
    expect(card('Time on the map')!.textContent).toBe(
      'Time on the mapunknown to 2026-12-31 07:00:002026-12-31 08:00:00 to now12h 0m',
    );
    expect(text()).toContain(
      'Only the newest 1 of those tagged “in this system” are shown, and older ones are left out.',
    );
    // The events left out lie between the two shown.
    expect(text().match(/with no changes( since)?/g)).toEqual(['with no changes since']);
    expect(toggle('Signatures linked to this connection')).toBeUndefined();
    expect(toggle('Everything in this system')).toBeDefined();
  });

  it('does not say that a signature is on the map when its system is not', async () => {
    const sig = event('08:00:00', { subjectType: 'signature' });
    await open(
      {
        ...ALIVE,
        subject: { type: 'signature', id: '5', targets: [linked.targets[0]!, A] },
        summary: { ...ALIVE.summary, isHidden: true },
        events: [sig],
        connection: null,
      },
      { type: 'signature' },
    );
    expect(tile('Died')).toBe('HiddenOff the map with its system, but not removed.');
    expect(text()).not.toMatch(/alive|still on the map/i);
  });

  it('ends a signature with the connection it led through', async () => {
    const sig = event('08:00:00', { subjectType: 'signature', actor: null, source: 'automation' });
    await open(
      {
        ...ENDED,
        subject: { type: 'signature', id: '5', targets: [linked.targets[0]!, A] },
        summary: {
          ...ENDED.summary,
          born: { at: sig.occurredAt, eventId: sig.id },
          died: { at: removed.occurredAt, eventId: '999' },
        },
        events: [sig],
        connection: null,
      },
      { type: 'signature' },
    );
    expect(tile('Born')).toContain('by automation');
    expect(tile('Died')).toContain('with the connection it led through');
    expect(card('Include in this trace')).toBeUndefined();
  });
});
