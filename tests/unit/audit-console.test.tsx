import type React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditLogRow, AuditSummary } from '@/types';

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
      const search = useSyncExternalStore(subscribe, () => window.location.search);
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

import { AuditConsole } from '@/components/audit/AuditConsole';

function event(id: number, over: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    subjectType: 'signature',
    subjectId: `9${id}`,
    action: 'added',
    verb: 'Added',
    noun: 'signature',
    targets: [
      { kind: 'signature', label: `SIG-${id}` },
      { kind: 'system', label: 'J105961' },
    ],
    changes: [],
    note: null,
    systemIds: ['10'],
    id: String(id),
    // A minute apart, so nothing is a burst unless a test says so.
    occurredAt: new Date(Date.UTC(2026, 11, 31, 20, id, 0, 7)).toISOString(),
    kind: 'signature.create',
    source: 'pilot',
    actor: { mainId: '1', mainName: 'Sable Rourke', actingId: '2', actingName: 'Sable Alt' },
    ...over,
  };
}

const SUMMARY: AuditSummary = {
  total: 40,
  bucketSeconds: 60,
  buckets: [
    { start: '2026-12-31T20:00:00.000Z', count: 30, removed: 2 },
    { start: '2026-12-31T20:01:00.000Z', count: 10, removed: 1 },
  ],
  facets: {
    type: { system: 0, connection: 0, signature: 40, note: 0, map: 0, access: 0 },
    // The view's own removals are in the buckets; this ignores its `action:` filters.
    action: { added: 0, changed: 0, removed: 999 },
    automation: 0,
    pilots: 5,
  },
};

/** Requests as `<route>?<parameters>`, in order. */
let requests: string[];
let answer: (route: string, params: URLSearchParams) => unknown;
let observed: Set<() => void>;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  requests = [];
  observed = new Set();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', async (url: string) => {
    const { pathname, search, searchParams } = new URL(url, 'http://test');
    const route = pathname.replace('/api/map/7/audit/', '');
    requests.push(`${route}${search}`);
    return { json: async () => answer(route, searchParams) };
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly reach: () => void;
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        this.reach = () => callback([{ isIntersecting: true }]);
      }
      observe() {
        observed.add(this.reach);
      }
      disconnect() {
        observed.delete(this.reach);
      }
    },
  );
  answer = (route) =>
    route === 'summary'
      ? { ok: true, data: { ...SUMMARY, now: '2027-01-01T00:00:00.000Z' } }
      : ok([event(2), event(1)]);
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

const ok = (rows: AuditLogRow[], nextCursor: string | null = null) => ({
  ok: true,
  data: { rows, nextCursor, now: '2027-01-01T00:00:00.000Z' },
});

async function open(search = '') {
  window.history.replaceState(null, '', `/map/7/audit${search}`);
  await act(async () => root.render(<AuditConsole mapId="7" mapName="Home chain" />));
}

const params = () => new URLSearchParams(window.location.search);
const text = () => container.textContent ?? '';
const bodyRows = () => [...container.querySelectorAll('table.min-w-\\[860px\\] tbody tr')];
const reachEnd = () => act(async () => observed.forEach((reach) => reach()));

async function click(label: string) {
  const button = [...container.querySelectorAll('button')].find(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  );
  if (!button) throw new Error(`No button "${label}"`);
  await act(async () => button.click());
}

describe('AuditConsole', () => {
  it('asks for the view in the URL, without the parts only the page uses', async () => {
    await open('?q=type%3Anote&range=7d&sort=asc&tz=local&group=off');
    expect(requests.toSorted()).toEqual([
      'events?q=type%3Anote&range=7d&sort=asc',
      'summary?q=type%3Anote&range=7d',
    ]);
  });

  it('shows rows while the counts are still pending, or when they fail', async () => {
    const answerBoth = answer;
    answer = (route, p) => (route === 'summary' ? new Promise(() => {}) : answerBoth(route, p));
    await open();
    expect(bodyRows()).toHaveLength(2);
    expect(text()).toContain('Counting events…');
    expect(text()).toContain('12-31 20:02:00.007');
    expect(text()).toContain('as Sable Alt');

    answer = (route, p) =>
      route === 'summary' ? { ok: false, error: 'nope' } : answerBoth(route, p);
    await click('Newest first');
    await click('Sable Rourke');
    expect(bodyRows()).toHaveLength(2);
    expect(text()).toContain('Counts are unavailable');
  });

  it('counts removals from the view, and pilots only without an actor filter', async () => {
    await open();
    expect(text()).toContain('40 events · 3 removals · 5 pilots · 2 loaded in 2 rows');
    await click('Sable Rourke');
    expect(text()).toContain('40 events · 3 removals · 2 loaded');
  });

  it.each(['desc', 'asc'])('loads the next page on scroll, sorted %s', async (sort) => {
    const ids = sort === 'asc' ? [1, 2, 3, 4, 5] : [5, 4, 3, 2, 1];
    const rows = ids.map((id) => event(id));
    answer = (route, p) => {
      if (route === 'summary') return { ok: true, data: SUMMARY };
      expect(p.get('sort') ?? 'desc').toBe(sort);
      const from = Number(p.get('cursor') ?? 0);
      return ok(rows.slice(from, from + 2), from + 2 < rows.length ? String(from + 2) : null);
    };
    await open(sort === 'asc' ? '?sort=asc' : '');
    expect(bodyRows()).toHaveLength(2);
    await reachEnd();
    expect(bodyRows()).toHaveLength(4);
    await reachEnd();
    const shown = bodyRows().map((tr) => /SIG-(\d)/.exec(tr.textContent ?? '')?.[1]);
    expect(shown).toEqual(ids.map(String));
    expect(observed.size).toBe(0);
    expect(text()).toContain('No more events in this view.');
  });

  it('stops after a failed page until asked to try again', async () => {
    let fail = true;
    answer = (route, p) => {
      if (route === 'summary') return { ok: true, data: SUMMARY };
      if (!p.has('cursor')) return ok([event(2)], 'next');
      return fail ? { ok: false, error: 'Database away.' } : ok([event(1)]);
    };
    await open();
    await reachEnd();
    expect(text()).toContain('Database away.');
    expect(observed.size).toBe(0);
    expect(bodyRows()).toHaveLength(1);
    fail = false;
    await click('Try again');
    expect(bodyRows()).toHaveLength(2);
  });

  it('keeps a bounded number of rows', async () => {
    let id = 0;
    // One burst, because thousands of table rows are slow in jsdom.
    const occurredAt = '2026-12-31T20:00:00.000Z';
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: SUMMARY }
        : ok(
            Array.from({ length: 1000 }, () => event((id += 1), { occurredAt })),
            'next',
          );
    await open();
    await reachEnd();
    expect(bodyRows()).toHaveLength(1);
    expect(observed.size).toBe(0);
    expect(text()).toContain('The list stops at 2,000 events.');
  });

  it('keeps zone, sort, grouping and the open event in the URL', async () => {
    await open();
    await click('Local');
    await click('Newest first');
    await click('Group bursts');
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: SUMMARY }
        : route === 'events/2'
          ? {
              ok: true,
              data: {
                row: event(2),
                payload: { raw: 1 },
                audit: null,
                now: '2026-12-31T20:07:00.007Z',
              },
            }
          : ok([event(2), event(1)]);
    await click('Open details of event 2');
    expect(Object.fromEntries(params())).toEqual({
      tz: 'local',
      sort: 'asc',
      group: 'off',
      event: '2',
    });
    const panel = container.querySelector('aside')!;
    expect(panel.textContent).toContain('Added signature SIG-2 in J105961');
    expect(panel.textContent).toContain('5m ago');
    expect(panel.textContent).toContain('"raw": 1');

    await click('Oldest first');
    await click('Group bursts');
    await click('EVE time');
    await click('Close details');
    expect(window.location.search).toBe('');
    expect(container.querySelector('aside')).toBeNull();
  });

  it('adds a filter for a clicked actor, system and signature', async () => {
    await open();
    await click('Sable Rourke');
    await click('J105961');
    await click('SIG-2');
    await click('J105961');
    expect(params().get('q')).toBe(
      '-source:automation actor:"Sable Rourke" system:J105961 sig:SIG-2',
    );
    expect(params().has('event')).toBe(false);
  });

  it('narrows to or excludes the actor from the detail panel', async () => {
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: SUMMARY }
        : route === 'events/2'
          ? {
              ok: true,
              data: { row: event(2), payload: {}, audit: null, now: '2027-01-01T00:00:00.000Z' },
            }
          : ok([event(2)]);
    await open('?q=actor%3AKet+-source%3Aautomation+hek&event=2');
    await click('Only this actor');
    expect(params().get('q')).toBe('actor:"Sable Rourke" hek');
    await click('Exclude this actor');
    expect(params().get('q')).toBe('-actor:"Sable Rourke" hek');
  });

  it('shows a burst as one row that opens', async () => {
    const at = '2026-12-31T20:00:00.000Z';
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: SUMMARY }
        : ok([1, 2, 3].map((id) => event(id, { occurredAt: at })));
    await open('?event=2');
    expect(bodyRows()).toHaveLength(1);
    expect(bodyRows()[0]!.textContent).toContain('3 signatures');
    expect(bodyRows()[0]!.hasAttribute('data-selected')).toBe(true);
    await click('Expand 3 events');
    expect(bodyRows().map((tr) => tr.hasAttribute('data-selected'))).toEqual([
      false,
      false,
      true,
      false,
    ]);
    await click('Collapse 3 events');
    expect(bodyRows()).toHaveLength(1);
  });

  it('names no pilot while actors are hidden', async () => {
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: SUMMARY }
        : {
            ok: true,
            data: { ...ok([event(1, { actor: undefined })]).data, actorsHidden: true },
          };
    await open();
    expect(text()).toContain('Blackout is in effect.');
    expect(bodyRows()[0]!.textContent).toContain('Hidden');
  });

  it('reports a view it cannot read and requests nothing', async () => {
    await open('?q=is%3Aodd+hek&from=soon');
    expect(text()).toContain('is:odd');
    expect(text()).toContain('from=soon');
    expect(requests).toEqual([]);
    expect(container.querySelector('table')).toBeNull();
  });
});
