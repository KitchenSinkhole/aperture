import type React from 'react';
import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditLogRow, AuditSummary } from '@/types';

const routerPush = vi.hoisted(() => vi.fn<(href: string) => void>());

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
  const router = { push: routerPush };
  return {
    useRouter: () => router,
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
    default: (props: React.ComponentProps<'a'>) => createElement('a', props),
  };
});

/** The realtime connection: what the page listens to, and the maps it is subscribed to. */
const realtime = vi.hoisted(() => ({
  listeners: new Set<(envelope: { task: string; load: unknown }) => void>(),
  subscribed: null as number | null,
  reconnect: () => {},
}));
vi.mock('@/lib/realtime/useRealtime', async () => {
  const { useEffect } = await import('react');
  return {
    useMapSubscription: (mapId: number | null) => {
      useEffect(() => {
        realtime.subscribed = mapId;
      }, [mapId]);
    },
    useRealtimeEvents: (listener: (envelope: { task: string; load: unknown }) => void) => {
      useEffect(() => {
        realtime.listeners.add(listener);
        return () => void realtime.listeners.delete(listener);
      }, [listener]);
    },
    useReconnectResync: (onReconnect: () => void) => {
      useEffect(() => {
        realtime.reconnect = onReconnect;
      }, [onReconnect]);
    },
  };
});

import { AuditConsole } from '@/components/audit/AuditConsole';
import { auditRangeBounds, parseAuditQuery, parseAuditView } from '@/lib/map/auditQuery';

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

const SUMMARY: AuditSummary & { now: string } = {
  now: '2027-01-01T00:00:00.000Z',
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
let observed: Set<(isSeen?: boolean) => void>;
let container: HTMLDivElement;
let root: Root;

const scrollIntoView = vi.fn();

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
      private readonly reach: (isSeen?: boolean) => void;
      private readonly isTop: boolean;
      constructor(
        callback: (entries: { isIntersecting: boolean }[]) => void,
        { rootMargin }: { rootMargin: string },
      ) {
        this.reach = (isSeen = true) => callback([{ isIntersecting: isSeen }]);
        // The mark at the top of a list sorted newest first, which a page just opened shows.
        this.isTop = rootMargin.includes('100000px');
      }
      observe() {
        observed.add(this.reach);
        // A browser reports once by itself. Other marks stay out of sight until a test scrolls.
        if (this.isTop) queueMicrotask(() => observed.has(this.reach) && this.reach());
      }
      disconnect() {
        observed.delete(this.reach);
      }
    },
  );
  answer = (route) =>
    route === 'summary' ? { ok: true, data: SUMMARY } : ok([event(2), event(1)]);
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockClear();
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
const scrollAway = () => act(async () => observed.forEach((reach) => reach(false)));
const reachEnd = () => act(async () => observed.forEach((reach) => reach()));

async function click(label: string) {
  const button = [...container.querySelectorAll('button')].find(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  );
  if (!button) throw new Error(`No button "${label}"`);
  await act(async () => button.click());
}

/** The export menu is drawn outside the page's own element. */
const exportCard = () =>
  document.body.querySelector<HTMLElement>('[data-slot=popover-content][aria-label^=Export]');
/** The addresses of the files the open export menu offers. */
const downloads = () =>
  [...exportCard()!.querySelectorAll<HTMLAnchorElement>('a[download]')].map(
    (a) => new URL(a.getAttribute('href')!, 'http://test'),
  );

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

  it('shows a system and its tag in the colour of its class, and filters by its name', async () => {
    const row = event(1, {
      subjectType: 'system',
      noun: 'system',
      kind: 'system.updated',
      targets: [{ kind: 'system', label: 'J153217', security: 'C6', code: 'C6 Static' }],
      changes: [
        {
          key: 'tag',
          label: 'tag',
          from: 'C6A',
          to: 'C6 Static',
          fromSecurity: 'C6',
          toSecurity: 'C6',
        },
        { key: 'status', label: 'status', from: 'empty', to: 'hostile' },
      ],
    });
    answer = (route) => (route === 'summary' ? { ok: true, data: SUMMARY } : ok([row]));
    await open();
    const colourOf = (label: string) =>
      [...bodyRows()[0]!.querySelectorAll<HTMLElement>('span')].findLast(
        (span) => span.textContent === label,
      )!.style.color;
    const ofClass = colourOf('J153217 C6 Static');
    expect(ofClass).not.toBe('');
    expect(colourOf('C6A')).toBe(ofClass);
    expect(colourOf('hostile')).toBe('');

    await click('J153217 C6 Static');
    expect(params().get('q')).toContain('system:J153217');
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

  it('links the details to the trace of what has a lifespan', async () => {
    let row = event(2);
    answer = (route) => {
      if (route === 'summary') return { ok: true, data: SUMMARY };
      if (route !== 'events/2') return ok([row]);
      return {
        ok: true,
        data: { row, payload: {}, audit: null, now: '2027-01-01T00:00:00.000Z' },
      };
    };
    const links = () =>
      [...container.querySelectorAll('aside a')]
        .filter((a) => a.textContent === 'Trace lifespan')
        .map((a) => a.getAttribute('href'));
    await open('?event=2&tz=local');
    expect(links()).toEqual(['/map/7/audit/trace/signature/92?tz=local&log=event%3D2']);

    await click('Close details');
    row = event(2, { subjectType: 'map', subjectId: null, kind: 'map.update', targets: [] });
    await open('?q=type%3Amap&event=2');
    expect(text()).toContain('map.update');
    expect(links()).toEqual([]);
  });

  it('says in the details that Blackout hides the jumps', async () => {
    let extra: object = { audit: { jumps: [] } };
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: SUMMARY }
        : route === 'events/2'
          ? {
              ok: true,
              data: { row: event(2), payload: {}, now: '2027-01-01T00:00:00.000Z', ...extra },
            }
          : ok([event(2)]);
    const notice = 'Jumps through this connection are hidden during Blackout.';
    await open('?event=2');
    expect(text()).toContain('Stored extras');
    expect(text()).not.toContain(notice);

    extra = { audit: null, jumpsHidden: true };
    await click('Close details');
    await open('?event=2');
    expect(text()).toContain(notice);
    expect(text()).not.toContain('Stored extras');
  });

  describe('export and links', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    /** Answer the count with so many events. */
    const withTotal = (total: number) => {
      const answerRest = answer;
      answer = (route, p) =>
        route === 'summary' ? { ok: true, data: { ...SUMMARY, total } } : answerRest(route, p);
    };
    const copied = () => new URL(writeText.mock.calls.at(-1)![0]);
    const copyViewLink = () =>
      act(async () =>
        [...exportCard()!.querySelectorAll('button')]
          .find((b) => b.textContent === 'Copy link to this view')!
          .click(),
      );

    beforeEach(() => {
      writeText.mockClear();
      vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
    });

    it('offers both formats for the window the list was read with', async () => {
      await open('?q=type%3Anote&sort=asc&range=1h&tz=local&event=2');
      await click('Export');
      expect(exportCard()!.textContent).toContain('Export 40 matching events');
      const view = {
        q: 'type:note',
        from: '2026-12-31T23:00:00.000Z',
        to: '2027-01-01T00:00:00.000Z',
        sort: 'asc',
      };
      expect(requests.at(-1)).toBe(`summary?${new URLSearchParams(view)}`);
      expect(downloads().map((url) => url.pathname)).toEqual(
        Array(2).fill('/api/map/7/audit/export'),
      );
      expect(downloads().map((url) => Object.fromEntries(url.searchParams))).toEqual([
        { ...view, format: 'csv' },
        { ...view, format: 'json' },
      ]);
    });

    it.each([
      [1, '', 'Export 1 matching event'],
      [10_000, '', 'Export 10,000 matching events'],
      [12_345, '', 'Export the newest 10,000 of 12,345 matching events'],
      [12_345, '?sort=asc', 'Export the oldest 10,000 of 12,345 matching events'],
      [0, '', 'No events to export'],
    ])('says how many of %i events will export from "%s"', async (total, search, title) => {
      withTotal(total);
      await open(search);
      await click('Export');
      expect(exportCard()!.querySelector('[role=status]')!.textContent).toBe(title);
      expect(downloads()).toHaveLength(total === 0 ? 0 : 2);
    });

    it('exports without the count when that fails', async () => {
      const answerRest = answer;
      answer = (route, p) =>
        route === 'summary' ? { ok: false, error: 'nope' } : answerRest(route, p);
      await open();
      await click('Export');
      expect(exportCard()!.textContent).toContain('The count is unavailable');
      expect(downloads()).toHaveLength(2);
    });

    it('copies a link that reopens the view as it is', async () => {
      const search =
        '?q=type%3Anote+hek&from=2026-12-31T20%3A00%3A00.000Z&to=2026-12-31T21%3A00%3A00.000Z&zoomed=7d&sort=asc&tz=local&group=off';
      await open(search);
      await click('Export');
      await copyViewLink();
      expect(copied().pathname).toBe('/map/7/audit');
      expect(parseAuditView(copied().searchParams)).toEqual(parseAuditView(params()));
      expect(copied().search).toBe(search);
    });

    it('copies a link to the open event in the current view', async () => {
      answer = (route) => {
        if (route === 'summary') return { ok: true, data: SUMMARY };
        if (route !== 'events/2') return ok([event(2)]);
        const now = '2027-01-01T00:00:00.000Z';
        return { ok: true, data: { row: event(2), payload: {}, audit: null, now } };
      };
      await open('?q=sig%3ASIG&range=7d&event=2');
      await click('Copy link to this event');
      expect(copied().href).toBe(
        `${window.location.origin}/map/7/audit?q=sig%3ASIG&range=7d&event=2`,
      );
    });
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
    expect(bodyRows()[0]!.hasAttribute('data-open')).toBe(true);
    await click('Expand 3 events');
    expect(bodyRows().map((tr) => tr.hasAttribute('data-open'))).toEqual([
      false,
      false,
      true,
      false,
    ]);
    await click('Collapse 3 events');
    expect(bodyRows()).toHaveLength(1);
  });

  describe('row menu and keyboard', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    beforeEach(() => {
      writeText.mockClear();
      routerPush.mockClear();
      vi.stubGlobal('navigator', { ...window.navigator, clipboard: { writeText } });
      answer = serveRows([event(3), event(2), event(1)]);
    });

    /** Answers with these rows, and with the details of each. */
    const serveRows =
      (rows: AuditLogRow[], extra: object = {}): typeof answer =>
      (route) => {
        if (route === 'summary') return { ok: true, data: { ...SUMMARY, ...extra } };
        const page = { ...ok(rows).data, ...extra };
        if (!route.startsWith('events/')) return { ok: true, data: page };
        const row = rows.find(({ id }) => route === `events/${id}`)!;
        return { ok: true, data: { row, payload: {}, audit: null, now: page.now, ...extra } };
      };

    /** Press a key where the focus is. jsdom does not click a focused button on Enter. */
    const press = (key: string, init: KeyboardEventInit = {}) =>
      act(async () => {
        const target = document.activeElement as HTMLElement;
        const down = new KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          ...init,
        });
        if (target.dispatchEvent(down) && key === 'Enter' && target !== document.body) {
          target.click();
        }
      });
    const selected = () => {
      const marked = bodyRows().filter((tr) => tr.hasAttribute('data-selected'));
      expect(marked.length).toBeLessThanOrEqual(1);
      return marked[0]?.querySelector('button')!.getAttribute('aria-label') ?? null;
    };
    const details = (id: number) => `Open details of event ${id}`;
    const menu = () => document.body.querySelector<HTMLElement>('[role=menu]:not([data-closed])');
    const items = () =>
      [...(menu()?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])].map(
        (item) => item.firstElementChild!.textContent,
      );
    const pick = (label: string) =>
      act(async () =>
        [...menu()!.querySelectorAll<HTMLElement>('[role=menuitem]')]
          .find((item) => item.firstElementChild!.textContent === label)!
          .click(),
      );
    const copied = () => writeText.mock.calls.at(-1)![0];

    it('moves with J and K, opens with Enter and closes with Esc', async () => {
      await open();
      expect(selected()).toBeNull();
      await press('j');
      expect(selected()).toBe(details(3));
      await press('k');
      expect(selected()).toBe(details(3));
      await press('J');
      await press('j');
      await press('j');
      expect(selected()).toBe(details(1));
      expect(scrollIntoView).toHaveBeenCalledTimes(5);
      expect(params().has('event')).toBe(false);

      await press('Enter');
      expect(params().get('event')).toBe('1');
      await press('k');
      expect(params().get('event')).toBe('1');
      await press('Enter');
      expect(params().get('event')).toBe('2');
      await press('Escape');
      expect(params().has('event')).toBe(false);
      expect(selected()).toBe(details(2));
      // The focus can be lost with what had it. The selection is not.
      (document.activeElement as HTMLElement).blur();
      await press('Enter');
      expect(params().get('event')).toBe('2');
    });

    it('presses the selected row with Enter, not what was clicked before', async () => {
      await open();
      const sort = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Newest first',
      )!;
      sort.focus();
      await press('j');
      await press('Enter');
      expect(Object.fromEntries(params())).toEqual({ event: '3' });
      // A control that has the focus keeps its Enter.
      sort.focus();
      await press('Enter');
      expect(Object.fromEntries(params())).toEqual({ event: '3', sort: 'asc' });
      await press('Escape');
      sort.focus();
      await press('Enter');
      expect(window.location.search).toBe('');
    });

    it('goes on from a clicked row, and from the event in the URL', async () => {
      await open('?event=2');
      await press('j');
      expect(selected()).toBe(details(1));
      await click(details(3));
      await press('j');
      expect(selected()).toBe(details(2));
    });

    it('steps through bursts, and opens them with Enter', async () => {
      const at = '2026-12-31T20:00:00.000Z';
      const burst = [3, 2, 1].map((id) => event(id, { occurredAt: at }));
      answer = serveRows([event(4), ...burst]);
      await open('?event=2');
      expect(selected()).toBe('Expand 3 events');
      await press('k');
      await press('j');
      await press('Enter');
      expect(selected()).toBe('Collapse 3 events');
      await press('j');
      expect(selected()).toBe(details(3));
      await press('c');
      expect(copied()).toContain('Added signature SIG-3 in J105961');
      await press('k');
      await press('Enter');
      expect(selected()).toBe('Expand 3 events');

      // A burst is no single event to link to, and here no single thing to trace.
      await press('l');
      await press('t');
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(routerPush).not.toHaveBeenCalled();
      await press('c');
      expect(copied()).toBe(
        '2026-12-31 20:00:00.000 EVE · Sable Rourke as Sable Alt · Added 3 signatures · J105961 · one paste · 0 ms',
      );
      await click('Actions for 3 events');
      expect(items()).toEqual([
        'Show ±5 min around this',
        'Only Sable Rourke',
        'Exclude Sable Rourke',
        'Only system J105961',
        'Copy row as text',
      ]);
    });

    it('offers the pivots of a row, without opening its details', async () => {
      await open('?tz=local');
      await click('Actions for event 2');
      expect(items()).toEqual([
        'Trace this signature',
        'Show ±5 min around this',
        'Only Sable Rourke',
        'Exclude Sable Rourke',
        'Only system J105961',
        'Copy link to this event',
        'Copy row as text',
      ]);
      expect(menu()!.querySelector('a')!.getAttribute('href')).toBe(
        '/map/7/audit/trace/signature/92?tz=local',
      );
      expect(selected()).toBe(details(2));
      expect(params().has('event')).toBe(false);
      await pick('Copy link to this event');
      expect(menu()).toBeNull();
      expect(new URL(copied()).search).toBe('?tz=local&event=2');
      expect(params().has('event')).toBe(false);
    });

    const rightClick = (row: number) =>
      act(async () => {
        // The browser takes the focus away when the press lands on plain text.
        (document.activeElement as HTMLElement).blur();
        bodyRows()[row]!.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
        );
      });
    /** Click a button as a mouse does, which gives it the focus first. */
    const mouseClick = async (label: string) => {
      const button = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === label || b.getAttribute('aria-label') === label,
      )!;
      button.focus();
      await click(label);
    };
    /** Long enough for a menu to take the focus, or to be gone and give it back. */
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    it('opens the menu on a right click', async () => {
      await open();
      await rightClick(1);
      expect(items()).toHaveLength(7);
      expect(selected()).toBe(details(2));
    });

    it.each([
      ['its button', () => mouseClick('Actions for event 2')],
      ['a right click', () => rightClick(1)],
    ])(
      'opens the details with Enter after a menu from %s',
      async (_, openMenu) => {
        const closings = [
          () => press('Escape'),
          () => press('c'),
          () => pick('Copy row as text'),
          () =>
            act(async () => {
              const init = { bubbles: true, pointerType: 'mouse' };
              document.body.dispatchEvent(new PointerEvent('pointerdown', init));
            }),
        ];
        for (const close of closings) {
          await open();
          // Popups used before, whose buttons are still there to take the focus.
          await mouseClick('Actions for event 3');
          await settle();
          await pick('Copy row as text');
          await mouseClick('Custom');
          await settle();
          await press('Escape');
          await settle();

          await openMenu();
          // A context menu takes no press outside it for its first half second.
          await act(() => new Promise((resolve) => setTimeout(resolve, 550)));
          expect(menu()!.contains(document.activeElement)).toBe(true);
          await close();
          expect(menu()).toBeNull();
          // At once, and when the menu has faded out.
          await press('Enter');
          expect(params().get('event')).toBe('2');
          await press('Escape');
          await settle();
          await press('Enter');
          expect(params().get('event')).toBe('2');
          expect(menu()).toBeNull();
          await press('Escape');
        }
      },
      20_000,
    );

    it('leaves the focus where it went while the menu faded out', async () => {
      await open();
      await rightClick(1);
      await settle();
      await press('Escape');
      await press('/');
      await settle();
      expect(document.activeElement).toBe(bar());
    });

    it('offers only what applies to the row', async () => {
      const unknown = { kind: 'system' as const, label: 'unknown system' };
      answer = serveRows([
        event(3, { source: 'automation', actor: null, targets: [unknown] }),
        event(2, { subjectType: 'map', subjectId: null, kind: 'map.update', targets: [] }),
        event(1, {
          subjectType: 'connection',
          kind: 'connection.create',
          targets: [
            { kind: 'system', label: 'J160318' },
            { kind: 'system', label: 'J105961' },
          ],
        }),
      ]);
      await open('?q=');
      await click('Actions for event 3');
      expect(items().slice(2)).toEqual([
        'Only automation',
        'Exclude automation',
        'Copy link to this event',
        'Copy row as text',
      ]);
      await pick('Copy row as text');
      await click('Actions for event 2');
      expect(items()[0]).toBe('Show ±5 min around this');
      expect(items()).toHaveLength(5);
      await pick('Copy row as text');
      await click('Actions for event 1');
      expect(items()[0]).toBe('Trace this connection');
      expect(items().filter((label) => label!.startsWith('Only system'))).toEqual([
        'Only system J160318',
        'Only system J105961',
      ]);
    });

    it('tells a deleted pilot from automation', async () => {
      answer = serveRows([event(1, { actor: null })]);
      await open();
      expect(bodyRows()[0]!.textContent).toContain('Deleted pilot');
      await press('j');
      await press('c');
      expect(copied()).toBe(
        '2026-12-31 20:01:00.007 EVE · Deleted pilot · Added signature SIG-1 in J105961',
      );
      await click('Actions for event 1');
      expect(items()).not.toContain('Only automation');
    });

    it('names no pilot while Blackout hides them', async () => {
      answer = serveRows([event(1, { actor: undefined })], { actorsHidden: true });
      await open();
      await press('j');
      await press('f');
      await press('x');
      expect(window.location.search).toBe('');
      await press('c');
      expect(copied()).toBe(
        '2026-12-31 20:01:00.007 EVE · Hidden · Added signature SIG-1 in J105961',
      );
      await click('Actions for event 1');
      expect(items()).toEqual([
        'Trace this signature',
        'Show ±5 min around this',
        'Only system J105961',
        'Copy link to this event',
        'Copy row as text',
      ]);
    });

    it('acts on the selected row with the keys of the menu', async () => {
      await open('?q=actor%3AKet+system%3Ahek');
      await press('j');
      await press('j');
      await press('t');
      expect(routerPush.mock.calls).toEqual([
        ['/map/7/audit/trace/signature/92?log=q%3Dactor%253AKet%2Bsystem%253Ahek'],
      ]);
      await press('l');
      expect(new URL(copied()).searchParams.get('event')).toBe('2');
      await press('f');
      expect(params().get('q')).toBe('system:hek actor:"Sable Rourke"');
      // The list was read anew, and the selection went along.
      expect(selected()).toBe(details(2));
      await press('x');
      expect(params().get('q')).toBe('system:hek -actor:"Sable Rourke"');
      await press('a');
      expect(Object.fromEntries(params())).toMatchObject({
        q: '',
        from: '2026-12-31T19:57:00.007Z',
        to: '2026-12-31T20:07:00.007Z',
      });
    });

    it('acts on the row of an open menu with its keys', async () => {
      await open();
      await press('j');
      await click('Actions for event 1');
      await act(async () =>
        menu()!.dispatchEvent(
          new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }),
        ),
      );
      expect(routerPush.mock.calls).toEqual([['/map/7/audit/trace/signature/91']]);
      expect(menu()).toBeNull();
    });

    it('narrows to one system in place of others', async () => {
      await open('?q=system%3Ahek+-system%3Ajita+rota');
      await click('Actions for event 2');
      await pick('Only system J105961');
      expect(params().get('q')).toBe('system:J105961 rota');
    });

    it('copies changes and notes, on one line', async () => {
      answer = serveRows([
        event(1, {
          subjectType: 'connection',
          action: 'changed',
          verb: 'Changed',
          noun: 'connection',
          targets: [
            { kind: 'system', label: 'J160318' },
            { kind: 'system', label: 'J105961' },
          ],
          changes: [
            { key: 'mass', label: 'mass', from: 'stable', to: 'critical' },
            { key: 'eol', label: 'EOL', from: null, to: 'yes' },
          ],
          note: 'seen\ntwice',
        }),
      ]);
      await open();
      await press('j');
      await press('c');
      expect(copied()).toBe(
        '2026-12-31 20:01:00.007 EVE · Sable Rourke as Sable Alt · Changed connection J160318 ↔ J105961 · mass stable → critical, EOL yes · seen twice',
      );
    });

    it('focuses the query bar with /, where keys only type', async () => {
      await open('?event=2');
      await press('/');
      expect(document.activeElement).toBe(bar());
      for (const key of ['j', 'x', '/', 'Escape']) await press(key);
      expect(selected()).toBe(details(2));
      expect(Object.fromEntries(params())).toEqual({ event: '2' });
      expect(document.activeElement).toBe(bar());
    });

    it('leaves key combinations and held-down keys alone', async () => {
      await open('?event=2');
      await press('c', { ctrlKey: true });
      await press('x', { metaKey: true });
      await press('f', { altKey: true });
      await press('c', { repeat: true });
      expect(writeText).not.toHaveBeenCalled();
      expect(window.location.search).toBe('?event=2');
      await press('j', { repeat: true });
      expect(selected()).toBe(details(1));
    });

    it.each(['Export', 'Custom', 'Actions for event 1'])(
      'does nothing while "%s" is open, whose Esc leaves the details open',
      async (label) => {
        const isPopupOpen = () =>
          !!document.body.querySelector(
            '[role=dialog]:not([data-closed]), [role=menu]:not([data-closed])',
          );
        await open('?event=2');
        await click(label);
        expect(isPopupOpen()).toBe(true);
        const before = selected();
        (document.activeElement as HTMLElement).blur();
        for (const key of ['j', 'x', '/']) await press(key);
        expect(selected()).toBe(before);
        expect(window.location.search).toBe('?event=2');

        await press('Escape');
        expect(isPopupOpen()).toBe(false);
        expect(params().get('event')).toBe('2');
        await press('Escape');
        expect(params().has('event')).toBe(false);
      },
    );
  });

  it('names no pilot while actors are hidden', async () => {
    answer = (route) =>
      route === 'summary'
        ? { ok: true, data: { ...SUMMARY, actorsHidden: true } }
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

  const bar = () => container.querySelector<HTMLInputElement>('input[role=combobox]')!;
  const chips = () =>
    [...container.querySelectorAll('button[aria-label^="Remove "]')].map((b) =>
      b.getAttribute('aria-label')!.slice('Remove '.length),
    );
  const options = () => [...container.querySelectorAll<HTMLElement>('[role=option]')];

  /** Type into the query bar as a browser would report it. */
  const typeQuery = (value: string) =>
    act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setValue.call(bar(), value);
      bar().dispatchEvent(new Event('input', { bubbles: true }));
    });
  /** jsdom does not submit a form on Enter, so an Enter nothing handled submits it here. */
  const press = (key: string) =>
    act(async () => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      if (bar().dispatchEvent(event) && key === 'Enter') bar().form!.requestSubmit();
    });

  it('turns typed filters and words into chips that can be removed', async () => {
    await open();
    expect(chips()).toEqual(['not source automation']);
    await typeQuery('system:J1 -action:added "scout rota" hek');
    expect(requests).toHaveLength(2);
    await press('Enter');
    expect(bar().value).toBe('');
    expect(params().get('q')).toBe('-source:automation system:J1 -action:added "scout rota" hek');
    expect(chips()).toEqual([
      'not source automation',
      'system J1',
      'not action added',
      'text scout rota',
      'text hek',
    ]);
    expect(requests).toHaveLength(4);

    await click('Remove not action added');
    await click('Remove text scout rota');
    expect(params().get('q')).toBe('-source:automation system:J1 hek');
    await click('Clear all');
    expect(window.location.search).toBe('?q=');
    expect(chips()).toEqual([]);
  });

  it('shows what is wrong with a typed query and requests nothing', async () => {
    await open();
    const before = requests.length;
    await typeQuery('hek is:odd');
    await press('Enter');
    expect(container.querySelector('[role=alert]')!.textContent).toContain(
      'is:odd: Unknown filter "is".',
    );
    expect(bar().value).toBe('hek is:odd');
    expect(window.location.search).toBe('');
    expect(requests).toHaveLength(before);
    expect(bodyRows()).toHaveLength(2);

    await typeQuery('hek');
    expect(container.querySelector('[role=alert]')!.textContent).toBe('');
  });

  it('keeps unreadable parts of a shared query until they are left out', async () => {
    await open('?q=is%3Aodd+hek+actor%3A"Sab');
    await click('Remove text hek');
    expect(params().get('q')).toBe('is:odd actor:"Sab');
    await click('System–');
    expect(params().get('q')).toBe('type:system is:odd actor:"Sab');
    expect(requests).toEqual([]);
    await click('Leave out what cannot be read');
    expect(params().get('q')).toBe('type:system');
    expect(requests).toHaveLength(2);
    expect(bodyRows()).toHaveLength(2);
  });

  it('shows the errors of a refused query under the bar', async () => {
    const refusal = {
      ok: false,
      error: 'q: Use at most 20 different filters and words.',
      errors: [{ token: 'q', message: 'Use at most 20 different filters and words.' }],
    };
    const answerAll = answer;
    answer = (route, p) => (p.get('q')?.includes('w20') ? refusal : answerAll(route, p));
    await open();
    await typeQuery(Array.from({ length: 21 }, (_, i) => `w${i}`).join(' '));
    await press('Enter');
    expect(container.querySelector('[role=alert]')!.textContent).toContain('Use at most 20');
    expect(text()).not.toContain('Try again');
    expect(container.querySelector('table')).toBeNull();
    await click('Remove text w20');
    expect(container.querySelector('[role=alert]')!.textContent).toBe('');
    expect(bodyRows()).toHaveLength(2);
  });

  it('toggles facets and shows their counts', async () => {
    await open();
    await click('Signature40');
    await click('−Removed999');
    await click('Note0');
    expect(params().get('q')).toBe('-source:automation type:signature action:removed type:note');
    await click('Note0');
    await click('Hide automation0');
    expect(params().get('q')).toBe('type:signature action:removed');
    const pressed = [...container.querySelectorAll('[aria-pressed=true]')].map(
      (b) => b.textContent,
    );
    expect(pressed).toEqual(['EVE time', 'Signature40', '−Removed999', '24h', 'Group bursts']);
    await click('Hide automation0');
    expect(params().get('q')).toBe('type:signature action:removed -source:automation');
  });

  describe('time controls', () => {
    const presets = () => [
      ...container.querySelectorAll<HTMLButtonElement>('[aria-label="Time range"] [aria-pressed]'),
    ];
    const pressed = () =>
      presets()
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.textContent);
    const bars = () => [
      ...container.querySelectorAll<HTMLButtonElement>('[aria-label="Events over time"] button'),
    ];
    const clickBar = (i: number) => act(async () => bars()[i]!.click());

    // The picker is drawn outside the page's own element.
    const field = (label: string) =>
      document.body.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    const openPicker = () => click('Custom');
    const fill = (label: string, value: string) =>
      act(async () => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setValue.call(field(label), value);
        field(label).dispatchEvent(new Event('input', { bubbles: true }));
      });
    const submitFormOf = (label: string) => act(async () => field(label).form!.requestSubmit());
    const pickZone = (name: string) =>
      act(async () =>
        [...document.body.querySelectorAll<HTMLButtonElement>('[data-slot=popover-content] button')]
          .find((b) => b.textContent === name)!
          .click(),
      );
    const typed = () => ['From date', 'From time', 'To date', 'To time'].map((l) => field(l).value);
    const range = () => [params().get('from'), params().get('to')];

    it('round-trips every preset through the URL', async () => {
      await open();
      expect(presets()).toHaveLength(9);
      for (const label of ['15m', '1h', '3h', '6h', '24h', '3d', '7d', '30d', 'All']) {
        await click(label);
        expect(params().get('range')).toBe(label === '24h' ? null : label.toLowerCase());
        expect(pressed()).toEqual([label]);
      }
      expect(requests).toContain('events?range=all');
    });

    it('zooms to what a bar counts, and back to the preset', async () => {
      await open('?range=7d');
      expect(text()).toContain('2026-12-31 20:00:00 to 2027-01-01 00:00:00 EVE');
      expect(bars()[0]!.title).toBe('12-31 20:00:00 to 12-31 20:00:59: 30 events, 2 removals');
      await clickBar(0);
      const first = ['2026-12-31T20:00:00.000Z', '2026-12-31T20:00:59.999Z'];
      expect(range()).toEqual(first);
      expect(pressed()).toEqual([]);
      const asked = new URLSearchParams({ from: first[0]!, to: first[1]! });
      expect(requests.slice(-2).toSorted()).toEqual([`events?${asked}`, `summary?${asked}`]);

      // A zoom within the zoom still resets to the preset.
      await clickBar(0);
      await click('Reset zoom');
      expect(window.location.search).toBe('?range=7d');
      expect(text()).not.toContain('Reset zoom');
    });

    it('cuts the last bar off at the end of the range, and resets to a custom range', async () => {
      const custom = { from: '2026-12-31T20:00:00.000Z', to: '2026-12-31T20:01:10.000Z' };
      await open(`?${new URLSearchParams(custom)}`);
      await clickBar(1);
      expect(range()).toEqual(['2026-12-31T20:01:00.000Z', custom.to]);
      await click('Reset zoom');
      expect(range()).toEqual([custom.from, custom.to]);
      expect(params().has('zoomed')).toBe(false);
    });

    it('takes a custom range in the selected zone', async () => {
      vi.stubEnv('TZ', 'Africa/Cairo');
      await open('?tz=local');
      await openPicker();
      expect(typed()).toEqual(['2026-12-31', '22:00:00', '2027-01-01', '02:00:00']);
      await fill('From time', '21:30:15');
      await fill('To date', '2026-12-31');
      await fill('To time', '22:30:00');
      await pickZone('EVE time');
      expect(typed()).toEqual(['2026-12-31', '19:30:15', '2026-12-31', '20:30:00']);
      await pickZone('Local');
      await submitFormOf('From date');
      expect(range()).toEqual(['2026-12-31T19:30:15.000Z', '2026-12-31T20:30:00.999Z']);
      expect(field('From date')).toBeNull();
      expect(text()).toContain('2026-12-31 21:30:15 to 2026-12-31 22:30:00 local');
      expect(text()).not.toContain('Reset zoom');
      await click('EVE time');
      expect(text()).toContain('2026-12-31 19:30:15 to 2026-12-31 20:30:00 EVE');
      vi.unstubAllEnvs();
    });

    it('shows local times of the browser, not of the server that drew the page', async () => {
      window.history.replaceState(
        null,
        '',
        '/map/7/audit?from=2026-12-31T20:00:00Z&to=2026-12-31T20:10:00Z&tz=local',
      );
      const page = <AuditConsole mapId="7" mapName="Home chain" />;
      vi.stubEnv('TZ', 'UTC');
      const drawn = document.createElement('div');
      drawn.innerHTML = renderToString(page);
      vi.stubEnv('TZ', 'Africa/Cairo');
      const onRecoverableError = vi.fn();
      const hydrated = await act(async () => hydrateRoot(drawn, page, { onRecoverableError }));
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(drawn.textContent).toContain('2026-12-31 22:00:00 to 2026-12-31 22:10:00 local');
      act(() => hydrated.unmount());
      vi.unstubAllEnvs();
    });

    it('applies an end that was not edited to the millisecond', async () => {
      await open('?from=2026-12-31T20:00:00.123Z&to=2026-12-31T20:10:00.456Z');
      await openPicker();
      await fill('To time', '20:05:00');
      await submitFormOf('To time');
      expect(range()).toEqual(['2026-12-31T20:00:00.123Z', '2026-12-31T20:05:00.999Z']);
    });

    it('keeps the view while a typed range cannot be used', async () => {
      await open();
      await openPicker();
      await fill('From time', 'noon');
      await submitFormOf('From time');
      expect(document.body.textContent).toContain('"From" is not a time this zone has.');
      await fill('From time', '20:00:00');
      await fill('From date', '2027-01-02');
      await submitFormOf('From time');
      expect(document.body.textContent).toContain('The range ends before it starts.');
      expect(window.location.search).toBe('');
    });

    it('shows the minutes around a pasted moment', async () => {
      await open('?q=system%3AJ1');
      await openPicker();
      await fill('Moment', 'soon');
      await submitFormOf('Moment');
      expect(document.body.textContent).toContain('No date and time found.');
      await fill('Moment', '[ 2026.12.31 20:06:41 ]');
      await submitFormOf('Moment');
      expect(range()).toEqual(['2026-12-31T20:01:41.000Z', '2026-12-31T20:11:41.000Z']);
      expect(params().get('q')).toBe('system:J1');
    });

    it('keeps a moment in a repeated hour when the zone is switched', async () => {
      vi.stubEnv('TZ', 'Europe/Warsaw');
      await open();
      await openPicker();
      // Warsaw shows 02:30 at 00:30 and again at 01:30 UTC.
      await fill('Moment', '2026-10-25 01:30:00');
      await pickZone('Local');
      expect(field('Moment').value).toBe('2026-10-25 02:30:00');
      await pickZone('EVE time');
      expect(field('Moment').value).toBe('2026-10-25 01:30:00');
      await pickZone('Local');
      await submitFormOf('Moment');
      expect(range()).toEqual(['2026-10-25T01:25:00.000Z', '2026-10-25T01:35:00.000Z']);
      vi.unstubAllEnvs();
    });

    it('moves its fields to a zone that changes outside the picker', async () => {
      vi.stubEnv('TZ', 'Africa/Cairo');
      const ends = 'from=2026-12-31T20:00:00.123Z&to=2026-12-31T20:10:15.456Z';
      await open(`?${ends}&tz=local`);
      await openPicker();
      await fill('Moment', '2026-12-31 22:06:41');
      // As the browser's Back does.
      await act(async () => window.history.replaceState(null, '', `/map/7/audit?${ends}`));
      expect(typed()).toEqual(['2026-12-31', '20:00:00', '2026-12-31', '20:10:15']);
      expect(field('Moment').value).toBe('2026-12-31 20:06:41');
      await fill('To time', '20:10:59');
      await submitFormOf('To time');
      expect(range()).toEqual(['2026-12-31T20:00:00.123Z', '2026-12-31T20:10:59.999Z']);
      vi.unstubAllEnvs();
    });

    it('shows everything around an event from the detail panel', async () => {
      await open('?q=type%3Anote&range=7d&event=2');
      await click('Show ±5 min around this');
      expect(Object.fromEntries(params())).toEqual({
        q: '',
        from: '2026-12-31T19:57:00.007Z',
        to: '2026-12-31T20:07:00.007Z',
        zoomed: '7d',
        event: '2',
      });
      await click('Reset zoom');
      expect(params().get('range')).toBe('7d');
    });

    it('does not pass a default off as a range it cannot read', async () => {
      await open('?from=soon&to=later');
      expect(container.querySelector('[aria-label="Time range"]')).toBeNull();
      await click('Leave out what cannot be read');
      expect(pressed()).toEqual(['24h']);
    });
  });

  describe('live', () => {
    const change = (mapId = 7, task = 'mapUpdate') =>
      act(async () => realtime.listeners.forEach((l) => l({ task, load: { mapId } })));
    const goLive = () => click('Live tail off');
    const liveRequests = () => requests.filter((request) => request.includes('after='));
    const shown = () => bodyRows().map((tr) => /SIG-(\d+)/.exec(tr.textContent ?? '')?.[1]);

    /** The log the server holds. Requests are answered from it as the API would. */
    let log: AuditLogRow[];
    /** The server's clock, or null to follow the (fake) one of the browser. */
    let now: string | null;
    /** Blackout restricts the viewer: no names, and no filtering by them. */
    let isHidden: boolean;

    function serve(route: string, p: URLSearchParams): { ok: true; data: object } {
      const at = now ?? new Date().toISOString();
      const envelope = { now: at, ...(isHidden && { actorsHidden: true }) };
      const shown = (row: AuditLogRow) =>
        isHidden ? { ...row, actor: undefined, note: null } : row;
      if (route.startsWith('events/')) {
        const row = log.find(({ id }) => route === `events/${id}`)!;
        return { ok: true, data: { row: shown(row), payload: {}, audit: null, ...envelope } };
      }

      const { q, range, sort } = parseAuditView(p).view;
      const { from, to } = auditRangeBounds(range, new Date(at));
      const { filters, text } = parseAuditQuery(q).query;
      const pilots = [...filters.filter((f) => f.key === 'actor').map((f) => f.value), ...text];
      const inView = log
        .filter(
          ({ occurredAt, actor }) =>
            (!from || occurredAt >= from.toISOString()) &&
            (!to || occurredAt <= to.toISOString()) &&
            (isHidden || pilots.every((name) => actor!.mainName.includes(name))),
        )
        .toSorted((a, b) => Number(a.id) - Number(b.id));
      if (route === 'summary') {
        const start = (from ?? new Date(inView[0]?.occurredAt ?? at)).toISOString();
        const buckets = [{ start, count: inView.length, removed: 0 }];
        return { ok: true, data: { ...SUMMARY, total: inView.length, buckets, ...envelope } };
      }

      const [after] = (p.get('after') ?? '').split('_');
      const rows = inView.filter(({ occurredAt }) => !after || occurredAt > after);
      if (sort === 'desc') rows.reverse();
      const start = p.has('cursor')
        ? rows.findIndex(({ id }) => p.get('cursor')!.endsWith(`_${id}`)) + 1
        : 0;
      const end = start + Number(p.get('limit') ?? 2);
      const last = rows[end - 1];
      const nextCursor = end < rows.length ? `${last!.occurredAt}_${last!.id}` : null;
      return {
        ok: true,
        data: { rows: rows.slice(start, end).map(shown), nextCursor, ...envelope },
      };
    }

    beforeEach(() => {
      log = [event(1), event(2)];
      now = '2026-12-31T20:03:00.000Z';
      isHidden = false;
      answer = serve;
    });

    const asked = (route: string) => requests.filter((r) => r.split('?')[0] === route).length;
    /** What the result line counts, once by the server and once in the list. */
    const totals = () => {
      const line = [...container.querySelectorAll('p')].find((p) =>
        p.textContent!.includes('loaded'),
      );
      return /^([\d,]+) event.* · ([\d,]+) loaded/
        .exec(line?.textContent ?? '')
        ?.slice(1, 3)
        .map(Number);
    };

    it('fetches once per change and adds each new row once, keeping loaded pages', async () => {
      log = [1, 2, 3].map((id) => event(id));
      await open('?range=1h');
      await reachEnd();
      expect(shown()).toEqual(['3', '2', '1']);
      await goLive();
      expect(realtime.subscribed).toBe(7);
      // What was committed since the page loaded is caught up with at once.
      expect(liveRequests()).toHaveLength(1);

      log.push(event(4));
      await change();
      expect(liveRequests()).toHaveLength(2);
      expect(Object.fromEntries(new URLSearchParams(liveRequests()[1]!.split('?')[1]))).toEqual({
        range: '1h',
        after: '2026-12-31T20:02:30.000Z_0',
        limit: '200',
      });
      expect(shown()).toEqual(['4', '3', '2', '1']);
      await change();
      expect(shown()).toEqual(['4', '3', '2', '1']);
    });

    it('asks for nothing unless it is on and the map itself changed', async () => {
      await open();
      const before = requests.length;
      await change();
      expect(realtime.subscribed).toBeNull();
      await goLive();
      await change(8);
      await change(7, 'characterUpdate');
      expect(requests.length - before).toBe(1);
      await click('Live: following new events');
      await change();
      expect(requests.length - before).toBe(1);
      expect(realtime.subscribed).toBeNull();
    });

    it('makes one more request for all the changes during one', async () => {
      await open();
      await goLive();
      const answerNow = answer;
      let finish = () => {};
      answer = (route, p) =>
        new Promise((resolve) => (finish = () => resolve(answerNow(route, p))));
      for (let i = 0; i < 5; i += 1) await change();
      expect(liveRequests()).toHaveLength(2);
      answer = answerNow;
      await act(async () => finish());
      expect(liveRequests()).toHaveLength(3);
    });

    it('shows an event that commits behind a newer one, in its place', async () => {
      await open();
      await goLive();
      log.push(event(4));
      now = '2026-12-31T20:04:01.000Z';
      await change();
      log.push(event(3, { occurredAt: '2026-12-31T20:03:55.000Z' }));
      await change();
      expect(shown()).toEqual(['4', '3', '2', '1']);
    });

    it('holds rows back while the list is scrolled away', async () => {
      await open();
      await goLive();
      await scrollAway();
      log.push(event(3), event(4));
      await change();
      expect(shown()).toEqual(['2', '1']);
      expect(text()).toContain('2 new events');
      await click('2 new events');
      expect(shown()).toEqual(['4', '3', '2', '1']);
      expect(scrollIntoView).toHaveBeenCalled();

      await scrollAway();
      log.push(event(5));
      await change();
      expect(text()).toContain('1 new event');
      await reachEnd();
      expect(shown()).toEqual(['5', '4', '3', '2', '1']);
      expect(text()).not.toContain('1 new event');
    });

    it.each([
      ['desc', 'k'],
      ['asc', 'j'],
    ])(
      'scrolls to where new events join on reaching the newest row, sorted %s',
      async (sort, key) => {
        await open(`?sort=${sort}`);
        await goLive();
        await scrollAway();
        const press = () =>
          act(async () =>
            window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true })),
          );
        await click('Open details of event 1');
        if (sort === 'asc') await click('Open details of event 2');
        scrollIntoView.mockClear();
        await press();
        const scrolledTo = scrollIntoView.mock.contexts as Element[];
        // The row, and then the mark that decides whether new events may join.
        expect(scrolledTo).toHaveLength(2);
        expect(scrolledTo[0]!.textContent).toContain('SIG-2');
        expect(scrolledTo[1]!.closest('table')).toBeNull();
        expect(scrolledTo[1]!.hasAttribute('aria-hidden')).toBe(true);
      },
    );

    it('adds rows at the end of a list sorted oldest first', async () => {
      await open('?sort=asc');
      await goLive();
      await reachEnd();
      log.push(event(3));
      await change();
      expect(shown()).toEqual(['1', '2', '3']);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    it('jumps to the newest events when those between are not loaded', async () => {
      log = [1, 2, 3, 4, 5, 6].map((id) => event(id));
      now = '2026-12-31T20:06:10.000Z';
      await open('?sort=asc');
      await goLive();
      log.push(event(7));
      await change();
      expect(shown()).toEqual(['1', '2']);
      await click('1 new event');
      expect(shown()).toEqual(['7']);
      expect(text()).toContain('The list no longer starts at the oldest event.');
      await click('Start over');
      expect(shown()).toEqual(['1', '2']);
    });

    it('is not offered for a range that has ended, and stops when one ends', async () => {
      const toggle = () =>
        [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Live'))!;
      vi.useFakeTimers();
      await open('?from=2026-12-31T20:00:00.000Z&to=2026-12-31T20:02:59.000Z');
      expect(toggle().disabled).toBe(true);

      await open('?from=2026-12-31T20:00:00.000Z&to=2026-12-31T20:05:00.000Z');
      await goLive();
      expect(toggle().getAttribute('aria-pressed')).toBe('true');
      await act(async () => vi.advanceTimersByTimeAsync(119_000));
      expect(toggle().disabled).toBe(false);
      const before = requests.length;
      await act(async () => vi.advanceTimersByTimeAsync(2000));
      expect(toggle().disabled).toBe(true);
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
      await change();
      expect(requests).toHaveLength(before);
      vi.useRealTimers();
    });

    it('counts new events again after a while, once however many there were', async () => {
      vi.useFakeTimers();
      await open('?range=all');
      await goLive();
      await act(async () => vi.advanceTimersByTimeAsync(3_600_000));
      expect(asked('summary')).toBe(1);
      for (const id of [3, 4, 5]) {
        log.push(event(id));
        await change();
      }
      expect(asked('summary')).toBe(1);
      expect(totals()).toEqual([2, 5]);
      await act(async () => vi.advanceTimersByTimeAsync(3_600_000));
      expect(asked('summary')).toBe(2);
      expect(totals()).toEqual([5, 5]);
      vi.useRealTimers();
    });

    it('does not read a page and new events at once', async () => {
      log = [1, 2, 3, 4].map((id) => event(id));
      await open('?sort=asc&range=all');
      await goLive();
      let finish = () => {};
      answer = (route, p) => {
        const reply = serve(route, p);
        return p.has('cursor') ? new Promise((resolve) => (finish = () => resolve(reply))) : reply;
      };
      await reachEnd();
      // It commits after the page was read, and belongs on it.
      log.push(event(5, { occurredAt: '2026-12-31T20:02:59.000Z' }));
      const before = liveRequests().length;
      await change();
      expect(liveRequests()).toHaveLength(before);
      await act(async () => finish());
      expect(liveRequests()).toHaveLength(before + 1);
      await reachEnd();
      expect(shown()).toContain('5');
    });

    it('does not pass the newest events of a large catch-up for all of them', async () => {
      log = [];
      await open('?range=all');
      await goLive();
      await scrollAway();
      // One burst, because thousands of table rows are slow in jsdom.
      const occurredAt = '2026-12-31T20:02:59.000Z';
      log = Array.from({ length: 2500 }, (_, i) => event(i + 1, { occurredAt }));
      await change();
      await click('2,000+ new events');
      expect(text()).toContain('1,000 loaded');
      expect(text()).not.toContain('No more events in this view.');
      const before = asked('events');
      await reachEnd();
      expect(asked('events')).toBe(before + 1);
      expect(text()).toContain('1,002 loaded');
    });

    describe('on a preset', () => {
      const MINUTE = 60_000;
      /** In steps, because a timer set by a render starts only once `act` is over. */
      const wait = async (ms: number, step = 15_000) => {
        for (let left = ms; left >= 0; left -= step) {
          await act(async () => vi.advanceTimersByTimeAsync(Math.min(left, step)));
        }
      };
      const ends = () => /(\d{4}-\S+ \S+) to (\S+ \S+) EVE/.exec(text())!.slice(1, 3);

      beforeEach(() => {
        vi.useFakeTimers({ now: new Date('2026-12-31T20:10:00.000Z') });
        now = null;
        log = [1, 3, 8].map((id) => event(id));
      });
      afterEach(() => vi.useRealTimers());

      it('lets old events go from the list and the counts on an idle map', async () => {
        await open('?range=15m');
        await reachEnd();
        await goLive();
        expect(shown()).toEqual(['8', '3', '1']);
        const before = asked('events');
        await wait(6.5 * MINUTE);
        expect(shown()).toEqual(['8', '3']);
        expect(totals()).toEqual([2, 2]);
        // The ends shown are half a minute old at most.
        expect(ends()[0]! >= '2026-12-31 20:01:00').toBe(true);
        expect(ends()[1]! >= '2026-12-31 20:16:00').toBe(true);
        await wait(20 * MINUTE);
        expect(shown()).toEqual([]);
        expect(text()).toContain('0 events');
        expect(text()).toContain('No events match.');
        expect(asked('events')).toBe(before);
        // Twice a minute at most, for 26 and a half minutes.
        expect(asked('summary')).toBeLessThanOrEqual(1 + 53);
      });

      it('exports the window the list showed when the menu was opened', async () => {
        await open('?range=15m');
        await reachEnd();
        await goLive();
        await wait(7 * MINUTE);
        expect(shown()).toEqual(['8', '3']);
        await click('Export');
        const [csv] = downloads();
        const [from, to] = ['from', 'to'].map((end) => csv!.searchParams.get(end)!);
        // The event at 20:01 has left the list, so the file must not hold it either.
        expect(from! > '2026-12-31T20:01:01' && from! <= '2026-12-31T20:02:01').toBe(true);
        expect(Date.parse(to!) - Date.parse(from!)).toBe(15 * MINUTE);
        expect(exportCard()!.textContent).toContain('Export 2 matching events');

        await wait(5 * MINUTE);
        expect(shown()).toEqual(['8']);
        expect(downloads()[0]!.href).toBe(csv!.href);
        expect(exportCard()!.textContent).toContain('Export 2 matching events');
      });

      it('is not counted more often than a bar passes', async () => {
        await open();
        await goLive();
        await wait(4 * 60 * MINUTE);
        // A bar of 24 hours is a little over 24 minutes wide.
        expect(asked('summary')).toBe(1 + 9);
      });

      it('counts the events the list holds once new ones have joined', async () => {
        await open('?range=15m');
        await reachEnd();
        await goLive();
        await wait(7 * MINUTE);
        log.push(event(17, { occurredAt: new Date().toISOString() }));
        await change();
        await wait(0.5 * MINUTE);
        expect(shown()).toEqual(['17', '8', '3']);
        expect(totals()).toEqual([3, 3]);
      });

      it.each([
        ['', ['8', '3'], '3'],
        ['&sort=asc', ['3', '8'], '3'],
      ])('moves on from an open event that left the list (%s)', async (sort, left, next) => {
        await open(`?range=15m${sort}`);
        await reachEnd();
        await goLive();
        await reachEnd();
        await click('Open details of event 1');
        await wait(6.5 * MINUTE);
        expect(shown()).toEqual(left);
        expect(params().get('event')).toBe('1');
        const selected = () =>
          bodyRows()
            .filter((tr) => tr.hasAttribute('data-selected'))
            .map((tr) => /SIG-(\d+)/.exec(tr.textContent ?? '')?.[1]);
        expect(selected()).toEqual([]);
        const press = (key: string) =>
          act(async () => {
            document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
          });
        // Nothing is selected to act on.
        await press('x');
        expect(params().has('q')).toBe(false);
        await press(sort ? 'j' : 'k');
        expect(selected()).toEqual([next]);
        await press(sort ? 'j' : 'k');
        expect(selected()).toEqual(['8']);
      });

      it('holds the window while the list is scrolled away', async () => {
        await open('?range=15m');
        await reachEnd();
        await goLive();
        await wait(5 * MINUTE);
        await scrollAway();
        log.push(event(15, { occurredAt: new Date().toISOString() }));
        await change();
        await wait(5 * MINUTE);
        expect(shown()).toEqual(['8', '3', '1']);
        expect(totals()).toEqual([3, 3]);
        const before = asked('summary');
        await wait(60 * MINUTE);
        expect(asked('summary')).toBe(before);
        expect(shown()).toEqual(['8', '3', '1']);
        expect(text()).toContain('1 new event');
        await reachEnd();
        await wait(MINUTE);
        expect(shown()).toEqual([]);
        expect(text()).toContain('0 events');
      });

      it('counts again at once when Live stops, and then stands still', async () => {
        await open();
        await goLive();
        await wait(30 * MINUTE);
        log.push(event(50, { occurredAt: new Date().toISOString() }));
        await change();
        expect(shown()).toEqual(['50', '8', '3']);
        await click('Live: following new events');
        await wait(0);
        const count = totals();
        expect(count).toEqual([4, 3]);
        const [before, span] = [requests.length, ends()];
        await wait(1000);
        log.push(event(51, { occurredAt: new Date().toISOString() }));
        await change();
        await wait(48 * 60 * MINUTE, 60 * MINUTE);
        expect(requests).toHaveLength(before);
        expect(shown()).toEqual(['50', '8', '3']);
        expect(ends()).toEqual(span);

        // A page is from the same window, though the preset would start much later now.
        await reachEnd();
        expect(shown()).toEqual(['50', '8', '3', '1']);
        await click('Newest first');
        await reachEnd();
        await reachEnd();
        expect(shown()).toEqual(['1', '3', '8', '50']);
        expect(text()).toContain('No more events in this view.');
        expect(totals()).toEqual([4, 4]);
      });

      it('catches up when Live is turned on again', async () => {
        await open('?range=15m');
        await reachEnd();
        await goLive();
        await scrollAway();
        log.push(event(11, { occurredAt: new Date().toISOString() }));
        await change();
        expect(text()).toContain('1 new event');
        await click('Live: following new events');
        expect(text()).not.toContain('1 new event');
        expect(shown()).toEqual(['8', '3', '1']);
        await wait(7 * MINUTE);
        await goLive();
        await wait(1000);
        expect(shown()).toEqual(['11', '8', '3']);
      });

      it('starts to roll only where the newest end is in view', async () => {
        await open('?range=15m&sort=asc');
        await goLive();
        await wait(60 * MINUTE);
        expect(shown()).toEqual(['1', '3']);
        // The rest of the window the list was read with.
        await act(async () => [...observed][0]!());
        expect(shown()).toEqual(['1', '3', '8']);
        await reachEnd();
        await wait(1000);
        expect(shown()).toEqual([]);
      });

      it('stops rolling while new events cannot be loaded', async () => {
        await open('?range=15m');
        await reachEnd();
        await goLive();
        answer = (route, p) => (p.has('after') ? { ok: false, error: 'Away.' } : serve(route, p));
        await change();
        await wait(60 * MINUTE);
        expect(shown()).toEqual(['8', '3', '1']);
      });

      it.each([['answered'], ['failed']])(
        'keeps details of an event that leaves, %s',
        async (how) => {
          answer = (route, p) =>
            route === 'events/1' && how === 'failed'
              ? { ok: false, error: 'Away.' }
              : serve(route, p);
          await open('?range=15m&event=1');
          await reachEnd();
          await goLive();
          await wait(7 * MINUTE);
          expect(shown()).toEqual(['8', '3']);
          const panel = container.querySelector('aside')!;
          expect(panel.textContent).toContain('Added signature SIG-1 in J105961');
        },
      );

      it('reads the preset again from now when it is chosen again', async () => {
        await open('?range=15m');
        log.push(event(19, { occurredAt: '2026-12-31T20:19:00.000Z' }));
        await wait(10 * MINUTE);
        expect(shown()).toEqual(['8', '3']);
        await click('15m');
        expect(shown()).toEqual(['19', '8']);
        expect(totals()).toEqual([2, 2]);
        expect(ends()).toEqual(['2026-12-31 20:05:00', '2026-12-31 20:20:00']);
      });

      describe('and the view is left and returned to', () => {
        /** Makes answers wait. @returns what lets them arrive, those of live fetches first or last. */
        const holdAnswers = () => {
          const held: { isLive: boolean; arrive: () => void }[] = [];
          answer = (route, p) => {
            const reply = serve(route, p);
            return new Promise((resolve) =>
              held.push({ isLive: p.has('after'), arrive: () => resolve(reply) }),
            );
          };
          return async (liveFirst: boolean) => {
            while (held.length > 0) {
              const next = held.findIndex(({ isLive }) => isLive === liveFirst);
              const [{ arrive }] = held.splice(Math.max(next, 0), 1) as [(typeof held)[0]];
              await act(async () => arrive());
            }
            answer = serve;
          };
        };
        const show = (search: string) =>
          act(async () => window.history.pushState(null, '', `/map/7/audit?${search}`));
        const flip = async () => {
          await click('Newest first');
          await click('Oldest first');
        };
        const loadAll = async () => {
          for (let i = 0; i < 6; i += 1) await reachEnd();
        };

        describe.each([
          ['sorting twice', flip],
          [
            'a filter and back',
            async () => {
              await show('range=1h&q=type%3Anote');
              await show('range=1h');
            },
          ],
        ])('%s', (_, leaveAndReturn) => {
          it.each([
            ['first', true],
            ['last', false],
          ])('loses no event that waited, new ones answered %s', async (_, liveFirst) => {
            await open('?range=1h');
            await loadAll();
            await goLive();
            await scrollAway();
            for (const id of [12, 14, 17]) {
              await wait(id * MINUTE - (Date.now() - Date.UTC(2026, 11, 31, 20)) + 1000);
              log.push(event(id));
              await change();
            }
            expect(text()).toContain('3 new events');
            const arrive = holdAnswers();
            await leaveAndReturn();
            // It commits while the view is on its way.
            log.push(event(18, { occurredAt: new Date().toISOString() }));
            await change();
            await arrive(liveFirst);
            await loadAll();
            await wait(MINUTE);
            expect(shown()).toEqual(['18', '17', '14', '12', '8', '3', '1']);
            expect(totals()).toEqual([7, 7]);
          });
        });

        it('counts the events of the list that is read afresh, Live having run before', async () => {
          await open('?range=15m');
          await reachEnd();
          await goLive();
          await wait(2 * MINUTE);
          await click('Live: following new events');
          await show('range=15m&q=type%3Anote');
          await wait(9 * MINUTE);
          log.push(event(21));
          await show('range=15m');
          await wait(0);
          expect(shown()).toEqual(['21', '8']);
          expect(totals()).toEqual([2, 2]);
          const [from, to] = ends();
          expect(from!.slice(0, 16)).toBe('2026-12-31 20:06');
          expect(to!.slice(0, 16)).toBe('2026-12-31 20:21');
        });

        it('counts the events of a list whose first rows come on the second attempt', async () => {
          answer = (route, p) =>
            route === 'events' ? { ok: false, error: 'Away.' } : serve(route, p);
          await open('?range=15m');
          await wait(10 * MINUTE);
          answer = serve;
          await click('Newest first');
          expect(shown()).toEqual(['8']);
          expect(totals()).toEqual([1, 1]);
          expect(ends()).toEqual(['2026-12-31 20:05:00', '2026-12-31 20:20:00']);
        });

        it('counts the events of a list sorted anew before its first rows came', async () => {
          const arrive = holdAnswers();
          await open('?range=15m');
          await wait(10 * MINUTE);
          await click('Newest first');
          await arrive(false);
          expect(shown()).toEqual(['8']);
          expect(totals()).toEqual([1, 1]);
        });

        it('keeps the window and its counts when it is only sorted anew', async () => {
          await open('?range=15m');
          await reachEnd();
          await goLive();
          await wait(4 * MINUTE);
          await click('Live: following new events');
          await wait(0);
          const [before, span] = [asked('summary'), ends()];
          await wait(30 * MINUTE);
          await flip();
          await reachEnd();
          expect(shown()).toEqual(['8', '3', '1']);
          expect(ends()).toEqual(span);
          expect(asked('summary')).toBe(before);
        });

        it('loses no event that waited when the range ends before it is sorted anew', async () => {
          await open('?from=2026-12-31T20:00:00.000Z&to=2026-12-31T20:20:00.000Z');
          await reachEnd();
          await goLive();
          await scrollAway();
          await wait(2 * MINUTE);
          log.push(event(11));
          await change();
          expect(text()).toContain('1 new event');
          await wait(10 * MINUTE);
          await click('Newest first');
          await loadAll();
          expect(shown()).toEqual(['1', '3', '8', '11']);
          expect(totals()).toEqual([4, 4]);
        });
      });
    });

    it('catches up after the connection was lost', async () => {
      await open();
      await goLive();
      log.push(event(3));
      await act(async () => realtime.reconnect());
      expect(shown()).toEqual(['3', '2', '1']);
    });

    it('says when new events could not be loaded', async () => {
      await open();
      await goLive();
      const answerRest = answer;
      answer = () => ({ ok: false, error: 'Database away.' });
      log.push(event(3));
      await change();
      expect(text()).toContain('New events could not be loaded: Database away.');
      answer = answerRest;
      await click('Load new events');
      expect(shown()).toEqual(['3', '2', '1']);
      expect(text()).not.toContain('Database away.');
    });

    describe('when Blackout changes under an open page', () => {
      const other = { mainId: '5', mainName: 'Dorn Hallix', actingId: '5', actingName: 'Dorn' };
      const choices = [['actor%3ASable'], ['Sable']];

      beforeEach(() => {
        log = [1, 2, 3, 4, 5, 6].map((id) =>
          event(id, id % 2 ? { actor: other, note: 'owned by Dorn Hallix' } : {}),
        );
        now = '2026-12-31T20:06:30.000Z';
      });

      it('reads the whole view again when it starts', async () => {
        await open('?event=6');
        await reachEnd();
        await goLive();
        await scrollAway();
        log.push(event(7));
        await change();
        expect(text()).toContain('1 new event');
        expect(text()).toMatch(/Sable.*Dorn/);
        const before = [asked('events') - liveRequests().length, asked('summary')];

        isHidden = true;
        await change();
        expect(text()).toContain('Blackout is in effect.');
        expect(text()).not.toMatch(/Sable|Dorn/);
        expect(shown()).toEqual(['7', '6']);
        expect(text()).not.toMatch(/\d new event/);
        expect([asked('events') - liveRequests().length, asked('summary')]).toEqual(
          before.map((n) => n + 1),
        );
        expect(requests.filter((request) => request === 'events/6')).toHaveLength(2);
      });

      // The API matches free text against pilot names too, while actors are shown.
      describe.each(choices)('with the query %s', (q) => {
        it.each([
          ['scrolling', reachEnd],
          ['Live', goLive],
          [
            'sorting twice',
            async () => {
              await click('Newest first');
              await click('Oldest first');
            },
          ],
        ])('reads the whole view again when %s shows that it lifted', async (_, act) => {
          isHidden = true;
          await open(`?q=${q}`);
          expect(shown()).toEqual(['6', '5']);
          expect(totals()).toEqual([6, 2]);
          isHidden = false;
          await act();
          expect(text()).not.toContain('Blackout is in effect.');
          expect(shown()).toEqual(['6', '4']);
          expect(totals()).toEqual([3, 2]);
        });

        it('reads the whole view again when sorting shows that it started', async () => {
          await open(`?q=${q}`);
          expect(totals()).toEqual([3, 2]);
          isHidden = true;
          await click('Newest first');
          expect(text()).toContain('Blackout is in effect.');
          expect(shown()).toEqual(['1', '2']);
          expect(totals()).toEqual([6, 2]);
        });
      });

      it('names no pilot in the open details through a second one', async () => {
        await open('?event=6');
        await goLive();
        const panel = () => container.querySelector('aside')!.textContent;
        for (const hidden of [true, false, true, false, true]) {
          isHidden = hidden;
          await change();
          if (hidden) expect(panel()).not.toContain('Sable');
          else expect(panel()).toContain('Sable Rourke');
        }
      });

      it('lets the details alone show it', async () => {
        await open();
        isHidden = true;
        await click('Open details of event 6');
        expect(text()).toContain('Blackout is in effect.');
        expect(text()).not.toMatch(/Sable|Dorn/);
      });

      it('ignores what was asked for before the view was read again', async () => {
        await open();
        await goLive();
        let arrive = () => {};
        answer = (route, p) => {
          const reply = serve(route, p);
          return p.has('cursor')
            ? new Promise((resolve) => (arrive = () => resolve(reply)))
            : reply;
        };
        await reachEnd();
        isHidden = true;
        await click('Open details of event 6');
        const before = requests.length;
        await act(async () => arrive());
        expect(shown()).toEqual(['6', '5']);
        expect(text()).not.toMatch(/Sable|Dorn/);
        // Apart from what Live asks for once the page above has made way.
        expect(requests.slice(before).every((request) => request.includes('after='))).toBe(true);
      });

      const orders = [true, false].flatMap((starts) =>
        ['summary', 'events'].flatMap((second) =>
          ['summary', 'events'].map((first) => ({ starts, second, first })),
        ),
      );
      describe.each(orders)(
        'between the list and its counts (starts: $starts, seen by $second, $first first)',
        ({ starts, second, first }) => {
          it.each([['type%3Asignature'], ...choices])('reads %s again once', async (q) => {
            const isFirst = { summary: true, events: true };
            let arrive = () => {};
            answer = (route, p) => {
              const early = isFirst[route as keyof typeof isFirst];
              isFirst[route as keyof typeof isFirst] = false;
              isHidden = early && route !== second ? !starts : starts;
              const reply = serve(route, p);
              if (!early || route === first) return reply;
              return new Promise((resolve) => (arrive = () => resolve(reply)));
            };
            await open(`?q=${q}`);
            await act(async () => arrive());
            expect([asked('events'), asked('summary')]).toEqual([2, 2]);
            expect(text().includes('Blackout is in effect.')).toBe(starts);
            expect(/Sable/.test(bodyRows()[0]!.textContent!)).toBe(!starts);
            const isNarrowed = !starts && q !== 'type%3Asignature';
            expect(shown()).toEqual(isNarrowed ? ['6', '4'] : ['6', '5']);
            expect(totals()).toEqual([isNarrowed ? 3 : 6, 2]);
          });
        },
      );
    });
  });

  describe('suggestions', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const pause = () => act(async () => vi.advanceTimersByTimeAsync(300));
    const asked = () => requests.filter((request) => request.startsWith('suggest'));

    it.each([
      ['actor', 'Sable Rourke', 'actor:"Sable Rourke"'],
      ['system', 'J105961', 'system:J105961'],
      ['sig', 'KVD-204', 'sig:KVD-204'],
    ])('offers values for %s:', async (key, value, filter) => {
      const answerRest = answer;
      answer = (route, p) =>
        route === 'suggest'
          ? {
              ok: true,
              data: [
                { value: 'Other', label: 'Other', hint: null, count: 1204 },
                { value, label: value, hint: 'a hint', count: 3 },
              ],
            }
          : answerRest(route, p);
      await open('?q=&range=7d');
      await typeQuery(`hek -${key}:x`);
      await typeQuery(`hek -${key}:xy`);
      expect(asked()).toEqual([]);
      await pause();
      expect(asked()).toEqual([`suggest?range=7d&key=${key}&q=xy`]);
      expect(options().map((option) => option.textContent)).toEqual([
        'Other1,204',
        `${value}a hint3`,
      ]);

      await press('ArrowUp');
      expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual(['false', 'true']);
      await press('Enter');
      expect(params().get('q')).toBe(`-${filter}`);
      // The rest of what was typed waits for its own Enter.
      expect(bar().value).toBe('hek ');
      expect(options()).toEqual([]);

      await typeQuery(`${key}:x`);
      await pause();
      await act(async () => options()[1]!.click());
      expect(params().get('q')).toBe(filter);
    });

    it('applies the text as typed unless a suggestion is chosen', async () => {
      const answerRest = answer;
      answer = (route, p) =>
        route === 'suggest'
          ? { ok: true, data: [{ value: 'KVD-204', label: 'KVD-204', hint: null, count: 1 }] }
          : answerRest(route, p);
      await open('?q=');
      await typeQuery('sig:KV');
      await pause();
      expect(options()).toHaveLength(1);
      await press('Enter');
      expect(params().get('q')).toBe('sig:KV');
    });

    it('keeps the list a suggestion was chosen from until more is typed', async () => {
      const answerRest = answer;
      answer = (route, p) =>
        route !== 'suggest'
          ? answerRest(route, p)
          : p.get('q') === 'abc-1'
            ? { ok: true, data: [{ value: 'ABC-101', label: 'ABC-101', hint: null, count: 1 }] }
            : new Promise(() => {});
      await open('?q=');
      await typeQuery('sig:abc-1');
      await pause();
      await typeQuery('sig:abc-10');
      await press('ArrowDown');
      await pause();
      expect(asked()).toHaveLength(1);
      expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual(['true']);

      await typeQuery('sig:abc-102');
      await pause();
      expect(asked().at(-1)).toBe('suggest?key=sig&q=abc-102');
      await typeQuery('sig:abc-1');
      await pause();
      await press('ArrowDown');
      await press('Enter');
      expect(params().get('q')).toBe('sig:ABC-101');
    });

    it('offers no pilots and says so while actors are hidden', async () => {
      answer = (route) =>
        route === 'summary'
          ? { ok: true, data: { ...SUMMARY, actorsHidden: true } }
          : { ok: true, data: { ...ok([]).data, actorsHidden: true } };
      await open();
      expect(text()).toContain('actor filters are unavailable');
      await typeQuery('actor:sa');
      await pause();
      expect(asked()).toEqual([]);
      expect(text()).toContain('Actor filters are unavailable during Blackout.');

      // Still said while the next view loads.
      answer = () => new Promise(() => {});
      await press('Enter');
      expect(chips()).toEqual(['not source automation', 'actor sa']);
      expect(text()).toContain('actor filters are unavailable');
    });

    it.each([
      ['cannot be read', '?q=is%3Aodd'],
      ['is refused', '?q=refused'],
    ])('says actors are hidden when the first view %s', async (_, search) => {
      answer = (route, p) =>
        route === 'suggest'
          ? { ok: true, data: [] }
          : p.get('q') === 'refused'
            ? { ok: false, error: 'No.', errors: [{ token: 'q', message: 'No.' }] }
            : { ok: true, data: { ...ok([]).data, actorsHidden: true } };
      await open(search);
      const before = requests.length;
      await typeQuery('hek');
      expect(requests).toHaveLength(before);
      await typeQuery('actor:sa');
      await typeQuery('actor:sab');
      await pause();
      expect(requests.slice(before)).toEqual(['events?q=&limit=1']);
      expect(text()).toContain('Blackout is in effect.');
      expect(text()).toContain('Actor filters are unavailable during Blackout.');
      await typeQuery('');
      expect(text()).toContain('Blackout is in effect.');
    });

    it('offers pilots on an unreadable view once actors are known to be shown', async () => {
      const answerRest = answer;
      answer = (route, p) =>
        route === 'suggest'
          ? { ok: true, data: [{ value: 'Sable', label: 'Sable', hint: null, count: 1 }] }
          : answerRest(route, p);
      await open('?q=is%3Aodd');
      await typeQuery('actor:sa');
      await pause();
      expect(requests).toEqual(['events?q=&limit=1', 'suggest?key=actor&q=sa']);
      expect(options()).toHaveLength(1);
      expect(text()).not.toContain('Blackout');
    });
  });
});
