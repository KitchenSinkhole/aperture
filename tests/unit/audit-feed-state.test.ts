import { describe, expect, it } from 'vitest';
import {
  EMPTY_FEED,
  MAX_LOADED_ROWS,
  emptied,
  withAnswer,
  withCaughtUp,
  withFirstPage,
  withLiveRows,
  withLiveStopped,
  withNextPage,
  type AuditFeedState,
  type AuditReading,
} from '@/components/audit/auditFeedState';
import { auditCursor, parseAuditCursor } from '@/lib/map/auditQuery';
import type { AuditLogRow, AuditRange, AuditView } from '@/types';

const START = Date.UTC(2026, 11, 31);

/** Event `n`, committed `n` seconds after the start. */
const event = (n: number): AuditLogRow => ({
  subjectType: 'system',
  subjectId: '1',
  action: 'changed',
  verb: 'Changed',
  noun: 'system',
  targets: [],
  changes: [],
  note: null,
  systemIds: ['1'],
  id: String(n),
  occurredAt: new Date(START + n * 1000).toISOString(),
  kind: 'system.updated',
  source: 'pilot',
  actor: { mainId: '1', mainName: 'Main', actingId: '2', actingName: 'Alt' },
});

/** Events `from` to `to`, in either direction. */
const events = (from: number, to: number) =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => event(from + (to < from ? -i : i)));

const ids = (rows: AuditLogRow[]) => rows.map(({ id }) => Number(id));
const cursor = (n: number) => auditCursor(event(n));
const at = (n: number) => event(n).occurredAt;

const ALL: AuditRange = { preset: 'all' };
const QUARTER: AuditRange = { preset: '15m' };
const QUARTER_S = 15 * 60;

const view = (sort: AuditView['sort']) => ({ viewKey: 'v', key: `v ${sort}`, sort });

/** A list whose first page was read at second `now`. */
const opened = (
  sort: AuditView['sort'],
  rows: AuditLogRow[],
  nextCursor: string | null,
  now: number,
  range = ALL,
) => withFirstPage(emptied(EMPTY_FEED, view(sort)), range, { rows, nextCursor, now: at(now) });

/** New events as of second `now`: all of them, or only the newest after second `since`. */
const live = (rows: AuditLogRow[], now: number, isComplete = true, since = 0) => ({
  since: at(since),
  rows,
  now: at(now),
  isComplete,
});

/** Event 9999 with the time of an earlier one, as if it took long to commit. */
const late = (after: number): AuditLogRow => ({
  ...event(9999),
  occurredAt: new Date(START + after * 1000 + 500).toISOString(),
});

/** Everything held, which must never pass the limit. */
const held = ({ rows, waiting }: AuditFeedState) => rows.length + waiting.length;
/** What the counter says. */
const counted = ({ waiting, letGo }: AuditFeedState) => waiting.length + letGo;

describe('audit feed state', () => {
  it('lets the oldest rows go and can load them again, newest first', () => {
    let feed = opened('desc', events(100, 1), cursor(1), 100);
    for (let n = 101; n <= 5000; n += 7) {
      feed = withCaughtUp(withLiveRows(feed, live(events(n + 6, n), n + 6)), ALL, at(n + 6));
      expect(held(feed)).toBeLessThanOrEqual(MAX_LOADED_ROWS);
    }
    const shown = ids(feed.rows);
    const newest = shown[0]!;
    const oldest = shown.at(-1)!;
    // Complete between its ends, and the next page starts right behind the last row.
    expect(shown).toEqual(ids(events(newest, oldest)));
    expect(parseAuditCursor(feed.nextCursor!)!.id).toBe(String(oldest));
    expect(held(feed)).toBeLessThan(MAX_LOADED_ROWS);
    const more = withNextPage(feed, {
      rows: events(oldest - 1, oldest - 100),
      nextCursor: cursor(oldest - 100),
    });
    expect(ids(more.rows).at(-1)).toBe(Math.max(oldest - 100, newest - MAX_LOADED_ROWS + 1));
  });

  it.each(['desc', 'asc'] as const)('keeps counting waiting events it lets go, %s', (sort) => {
    const isAsc = sort === 'asc';
    let feed = opened(sort, isAsc ? events(1, 800) : events(800, 1), null, 800);
    for (let n = 801; n <= 3800; n += 100) {
      feed = withLiveRows(feed, live(events(n + 99, n), n + 99));
      expect(held(feed)).toBeLessThanOrEqual(MAX_LOADED_ROWS);
      expect(counted(feed)).toBe(n + 99 - 800);
      // Some of what is being read stays.
      expect(feed.rows.length).toBeGreaterThanOrEqual(500);
    }
    // Reading the last seconds again counts nothing twice.
    expect(counted(withLiveRows(feed, live(events(3800, 2700), 3801)))).toBe(3000);

    feed = withCaughtUp(feed, ALL, at(3800));
    expect(counted(feed)).toBe(0);
    const oldest = Math.min(...ids(feed.rows));
    expect(ids(feed.rows)).toEqual(ids(isAsc ? events(oldest, 3800) : events(3800, oldest)));
    // What was let go comes with the next pages, or the list says it is cut.
    expect(feed).toMatchObject(
      isAsc ? { isCut: true, nextCursor: null } : { nextCursor: cursor(oldest) },
    );
  });

  it.each(['desc', 'asc'] as const)(
    'does not pass the newest events of a large catch-up for all of them, %s',
    (sort) => {
      const empty = opened(sort, [], null, 100);
      const behind = withLiveRows(empty, live(events(5000, 3001), 5000, false));
      expect(held(behind)).toBeLessThan(MAX_LOADED_ROWS);
      expect(counted(behind)).toBe(2000);
      const feed = withCaughtUp(behind, ALL, at(5000));
      const oldest = Math.min(...ids(feed.rows));
      expect(Math.max(...ids(feed.rows))).toBe(5000);
      expect(feed).toMatchObject(
        sort === 'asc' ? { isCut: true } : { nextCursor: cursor(oldest), isCut: false },
      );
    },
  );

  it('leaves no hole below a large catch-up', () => {
    const waiting = withLiveRows(
      opened('desc', events(100, 1), null, 100),
      live([event(101)], 101),
    );
    const behind = withLiveRows(waiting, live(events(5000, 3001), 5000, false));
    expect(counted(behind)).toBe(2001);
    const feed = withCaughtUp(behind, ALL, at(5000));
    // Neither the old rows nor the event that waited, as what lies between is not loaded.
    expect(ids(feed.rows)).toEqual(ids(events(5000, 4001)));
    expect(feed.nextCursor).toBe(cursor(4001));
  });

  it.each(['desc', 'asc'] as const)(
    'keeps what waits when a large catch-up brings it again, %s',
    (sort) => {
      const isAsc = sort === 'asc';
      const first = opened(sort, isAsc ? events(1, 100) : events(100, 1), null, 100);
      const large = events(5000, 3001);
      let feed = withLiveRows(first, live(large, 5000, false));
      feed = withLiveRows(feed, live(large, 5001, false, 2900));
      expect(counted(feed)).toBe(2000);
      feed = withLiveRows(feed, live([event(5001), ...large.slice(0, -1)], 5002, false, 2900));
      expect(counted(feed)).toBe(2001);
      const shown = ids(withCaughtUp(feed, ALL, at(5002)).rows);
      expect(shown).toEqual(ids(isAsc ? events(4001, 5001) : events(5001, 4001)));
    },
  );

  it.each(['desc', 'asc'] as const)(
    'counts nothing as new when a large catch-up brings only loaded rows, %s',
    (sort) => {
      const isAsc = sort === 'asc';
      const full = opened(sort, isAsc ? events(101, 2100) : events(2100, 101), null, 2100);
      const feed = withLiveRows(full, live(events(2100, 101), 2101, false));
      expect(counted(feed)).toBe(0);
      expect(feed.rows).toEqual(full.rows);
      // An event older than all of these can have committed late.
      expect(feed).toMatchObject(isAsc ? { isCut: true } : { nextCursor: cursor(101) });
    },
  );

  it('loads the last rows again that a large catch-up could not check, oldest first', () => {
    const first = opened('asc', events(1, 100), cursor(100), 3000);
    const feed = withLiveRows(first, live(events(3000, 1001), 3000, false, 90));
    expect(counted(feed)).toBe(0);
    expect(ids(feed.rows)).toEqual(ids(events(1, 89)));
    expect(feed.nextCursor).toBe(auditCursor({ occurredAt: at(90), id: '0' }));
  });

  it.each(['desc', 'asc'] as const)(
    'leaves no hole at a late event that waits once others were let go, %s',
    (sort) => {
      const isAsc = sort === 'asc';
      const first = opened(sort, isAsc ? events(1, 1200) : events(1200, 1), null, 1200);
      let feed = withLiveRows(first, live([late(1190)], 1200));
      feed = withLiveRows(
        feed,
        live(
          [late(1180)].map((row) => ({ ...row, id: '9998' })),
          1200,
        ),
      );
      feed = withLiveRows(feed, live(events(2199, 1201), 2199));
      expect(feed.letGo).toBe(1);
      const shown = withCaughtUp(feed, ALL, at(2199)).rows;
      const expected = [...events(2199, 1191), late(1190)];
      expect(shown).toEqual(isAsc ? expected.reverse() : expected);
    },
  );

  it('lets the oldest go from the top, oldest first', () => {
    let feed = opened('asc', events(1, 1900), null, 1900);
    feed = withCaughtUp(withLiveRows(feed, live(events(1901, 2100), 2100)), ALL, at(2100));
    expect(ids(feed.rows)).toEqual(ids(events(ids(feed.rows)[0]!, 2100)));
    expect(feed).toMatchObject({ isCut: true, nextCursor: null });
    // What was let go does not come back as new.
    const first = ids(feed.rows)[0]!;
    expect(counted(withLiveRows(feed, live(events(first - 10, first + 10), 2101)))).toBe(0);
  });

  it.each(['desc', 'asc'] as const)('leaves no hole at a late event behind the cut, %s', (sort) => {
    const isAsc = sort === 'asc';
    const full = opened(sort, isAsc ? events(1, 1900) : events(1900, 1), null, 1900);
    const waiting = withLiveRows(full, live([late(5)], 1900));
    const cut = withLiveRows(waiting, live(events(2050, 1901), 2050));
    // Still counted, though the rows around it have gone.
    expect(counted(cut)).toBe(151);
    const shown = ids(withCaughtUp(cut, ALL, at(2050)).rows);
    const oldest = Math.min(...shown);
    expect(oldest).toBeGreaterThan(5);
    expect(shown).toEqual(ids(isAsc ? events(oldest, 2050) : events(2050, oldest)));
  });

  it('keeps a page within the limit and continues from its last kept row', () => {
    const feed = withNextPage(opened('desc', events(5000, 3050), cursor(3050), 5000), {
      rows: events(3049, 2950),
      nextCursor: cursor(2950),
    });
    expect(feed.rows).toHaveLength(MAX_LOADED_ROWS);
    expect(feed.nextCursor).toBe(cursor(3001));
  });

  it('keeps an event waiting that the limit cuts off a page which brings it too', () => {
    const full = opened('asc', events(1, 1999), cursor(1999), 1999);
    const behind: AuditFeedState = { ...full, waiting: [event(2001)] };
    const feed = withNextPage(behind, { rows: events(2000, 2001), nextCursor: null });
    expect(feed.rows).toHaveLength(1999);
    expect(ids(feed.waiting)).toEqual([2001]);
    expect(feed.nextCursor).toBe(cursor(1999));
  });

  it('leaves events beyond the last loaded row to the pages that bring them', () => {
    const feed = withLiveRows(
      opened('desc', events(100, 91), cursor(91), 100),
      live(events(101, 80), 101),
    );
    expect(ids(feed.waiting)).toEqual([101]);
  });

  it('puts an event that commits late among the loaded rows, oldest first', () => {
    const opening = opened('asc', [event(1), event(3)], cursor(3), 5);
    const feed = withLiveRows(opening, live([event(6), event(4), event(2)], 6));
    expect(ids(feed.rows)).toEqual([1, 2, 3]);
    expect(ids(feed.waiting)).toEqual([6]);
    expect(feed.joined).toBe(1);
    // The pages end with the window, so event 6 is left to the ones that wait.
    const more = withNextPage(feed, { rows: events(4, 5), nextCursor: null });
    expect(ids(withCaughtUp(more, ALL, at(6)).rows)).toEqual(ids(events(1, 6)));
  });

  describe('the window of a preset', () => {
    it.each(['desc', 'asc'] as const)('moves with the list, %s', (sort) => {
      const isAsc = sort === 'asc';
      let feed = opened(sort, isAsc ? events(1, 10) : events(10, 1), null, 10, QUARTER);
      feed = withLiveRows(feed, live([event(11)], 11));
      feed = withCaughtUp(feed, QUARTER, at(QUARTER_S + 5));
      expect(feed.window).toEqual({ from: at(5), to: at(QUARTER_S + 5) });
      expect(ids(feed.rows)).toEqual(ids(isAsc ? events(5, 11) : events(11, 5)));
    });

    it('has no more pages once a loaded row has left it', () => {
      const first = opened('desc', events(10, 6), cursor(6), 10, QUARTER);
      const ready = withLiveRows(first, live([], 11));
      expect(withCaughtUp(ready, QUARTER, at(QUARTER_S + 6)).nextCursor).toBe(cursor(6));
      const moved = withCaughtUp(ready, QUARTER, at(QUARTER_S + 7));
      expect(ids(moved.rows)).toEqual([10, 9, 8, 7]);
      expect(moved.nextCursor).toBeNull();
    });

    it('leaves out the part of a page that has left it since', () => {
      const first = withLiveRows(
        opened('desc', events(10, 6), cursor(6), 10, QUARTER),
        live([], 10),
      );
      const moved = withCaughtUp(first, QUARTER, at(QUARTER_S + 3));
      const feed = withNextPage(moved, { rows: events(5, 1), nextCursor: cursor(1) });
      expect(ids(feed.rows)).toEqual(ids(events(10, 3)));
      expect(feed.nextCursor).toBeNull();
    });

    it('goes no further than new events have been read', () => {
      const feed = opened('desc', events(10, 1), null, 10, QUARTER);
      expect(withCaughtUp(feed, QUARTER, at(5000)).window!.to).toBe(at(10));
      const failed = { ...withLiveRows(feed, live([event(20)], 20)), isCaughtUp: false };
      expect(withCaughtUp(failed, QUARTER, at(5000)).window!.to).toBe(at(20));
    });

    it('stays when the view is sorted anew, and goes with the view', () => {
      const feed = withCaughtUp(
        withLiveRows(opened('desc', [event(10)], null, 10, QUARTER), live([event(11)], 11)),
        QUARTER,
        at(20),
      );
      const page = { rows: [event(10), event(11)], nextCursor: null, now: at(500) };
      expect(emptied(feed, view('asc'))).toMatchObject({ windowId: feed.windowId, rows: [] });
      const sorted = withFirstPage(emptied(feed, view('asc')), QUARTER, page);
      expect(sorted).toMatchObject({ window: feed.window, isWindowMoved: true, joined: 1 });
      // New events are missing from where the window ends, not from when the page was read.
      expect(sorted.readUpTo).toBe(at(20));
      expect(emptied(feed, { ...view('asc'), viewKey: 'w' })).toMatchObject({
        window: null,
        joined: 0,
        windowId: feed.windowId + 1,
      });
      // A list that never had its first page has no window to keep.
      const unread = emptied(EMPTY_FEED, view('desc'));
      expect(emptied(unread, view('asc')).windowId).toBe(unread.windowId + 1);
    });

    it('stands still without Live, and what waited is read again later', () => {
      const waiting = withLiveRows(
        opened('desc', events(10, 1), null, 10, QUARTER),
        live([event(50)], 60),
      );
      const stopped = withLiveStopped(waiting);
      expect(stopped).toMatchObject({ rows: waiting.rows, window: waiting.window, waiting: [] });
      expect(stopped.readUpTo).toBe(at(10));
    });
  });
});

describe('audit reading', () => {
  const unread: AuditReading = { id: 0, answered: null, actorsHidden: null };

  it('starts again when two answers disagree, in either order', () => {
    for (const first of [true, false]) {
      const agreed = withAnswer(withAnswer(unread, 0, first), 0, first);
      expect(agreed).toEqual({ id: 0, answered: first, actorsHidden: first });
      const next = withAnswer(agreed, 0, !first);
      expect(next).toEqual({ id: 1, answered: null, actorsHidden: !first });
      // What was still on its way belongs to the reading before.
      expect(withAnswer(next, 0, first)).toBe(next);
      expect(withAnswer(next, 1, !first)).toMatchObject({ id: 1, answered: !first });
    }
  });
});
