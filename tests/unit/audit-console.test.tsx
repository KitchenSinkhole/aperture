import type React from 'react';
import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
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
    route === 'summary' ? { ok: true, data: SUMMARY } : ok([event(2), event(1)]);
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
          ? { ok: true, data: SUMMARY }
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
