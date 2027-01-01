import { auditCursor, auditRangeBounds } from '@/lib/map/auditQuery';
import type {
  AuditLogPage,
  AuditLogRow,
  AuditQueryError,
  AuditRange,
  AuditSpan,
  AuditView,
} from '@/types';

/**
 * The most events the page holds. A log can have millions, and every loaded one costs
 * memory and table rows for as long as the page is open.
 */
export const MAX_LOADED_ROWS = 2000;

/** What live events cut a full list down to, which leaves scrolling room to load some again. */
const ROWS_AFTER_CUT = 1500;

/** The most events that wait once the page is full, so that some of the list stays. */
const WAITING_AFTER_CUT = 1000;

/** What the routes that read events add to their data. */
export type Envelope = { now: string; actorsHidden?: true };

/** Whether Blackout hides actors, as far as the answers have said. */
export type AuditReading = {
  /** Counts up whenever everything on the page has to be read again. */
  id: number;
  /** What the answers to this reading say, or null until one has come. */
  answered: boolean | null;
  /** The latest known, also while a new reading has no answer yet. */
  actorsHidden: boolean | null;
};

/**
 * A question asked during reading `id` has been answered. If it disagrees with an earlier
 * answer to the same reading, Blackout started or lifted between the two, so everything is
 * read again. Answers to older readings say nothing about this one.
 */
export function withAnswer(reading: AuditReading, id: number, actorsHidden: boolean): AuditReading {
  if (reading.id !== id || reading.answered === actorsHidden) return reading;
  if (reading.answered !== null) return { id: id + 1, answered: null, actorsHidden };
  return { id, answered: actorsHidden, actorsHidden };
}

/** Which question a list answers. */
type FeedView = {
  /** The view apart from its sort: what its window and its counts belong to. */
  viewKey: string;
  /** The view with its sort. Rows of any other are never shown. */
  key: string;
  sort: AuditView['sort'];
};

/**
 * The loaded part of one view. `rows` and `waiting` are in the view's order and share no
 * event. The log between the first and the last of `rows` is complete, and `nextCursor` is
 * the position of the last one.
 */
export type AuditFeedState = FeedView & {
  /** Counts up whenever the list starts over, also for a view that was shown before. */
  visit: number;
  /** The visit that chose the window. Counts of another one do not belong to this list. */
  windowId: number;
  /** The time the rows, and the pages still to load, are from. Null until the first answer. */
  window: AuditSpan | null;
  /** The window is not the one the view was first read with. */
  isWindowMoved: boolean;
  rows: AuditLogRow[];
  /** Live events that are not in the list yet. */
  waiting: AuditLogRow[];
  /**
   * How many more waited and are no longer held. If there are any, unloaded events lie
   * between `rows` and `waiting`, possibly more than these.
   */
  letGo: number;
  nextCursor: string | null;
  /** The list no longer starts at the oldest event of a view sorted oldest first. */
  isCut: boolean;
  loading: boolean;
  error: string | null;
  /** The parts of the view the API refused, if that is why there are no rows. */
  refused: AuditQueryError[];
  /** The server's clock when it read the first page, or null until it has. */
  answeredAt: string | null;
  /** Up to when `rows` and `waiting` have every event, by the server's clock. */
  readUpTo: string | null;
  /** Live has read up to now, and each change since brings another read. */
  isCaughtUp: boolean;
  /** Why the last request for new events failed. */
  liveError: string | null;
  /** How many live events have joined the rows since the view was first read. */
  joined: number;
};

export const EMPTY_FEED: AuditFeedState = {
  viewKey: '',
  key: '',
  sort: 'desc',
  visit: 0,
  windowId: 0,
  window: null,
  isWindowMoved: false,
  rows: [],
  waiting: [],
  letGo: 0,
  nextCursor: null,
  isCut: false,
  loading: false,
  error: null,
  refused: [],
  answeredAt: null,
  readUpTo: null,
  isCaughtUp: false,
  liveError: null,
  joined: 0,
};

const NOTHING_TO_LOAD = { nextCursor: null, loading: false, error: null } as const;

/** The time a range covers at `now`, which is as far as anything can have been read. */
export function auditWindow(range: AuditRange, now: string): AuditSpan {
  const bounds = auditRangeBounds(range, new Date(now));
  const from = (bounds.from ?? new Date(0)).toISOString();
  const to = bounds.to?.toISOString();
  const end = to !== undefined && to < now ? to : now;
  return { from, to: end > from ? end : from };
}

/**
 * A view starts over with nothing loaded. Of the one before, only the window can stay, if
 * there was one and just the sort is different. Otherwise the first page brings a new one.
 */
export function emptied(
  previous: AuditFeedState,
  view: FeedView,
  keepsWindow = true,
): AuditFeedState {
  const visit = previous.visit + 1;
  const empty = { ...EMPTY_FEED, ...view, visit, windowId: visit };
  const { viewKey, window, windowId, isWindowMoved, joined } = previous;
  if (viewKey !== view.viewKey || window === null || !keepsWindow) return empty;
  return { ...empty, window, windowId, isWindowMoved, joined };
}

/** The first page of a view has been asked for and could not be had. */
export function withFailure(
  feed: AuditFeedState,
  error: string,
  refused: AuditQueryError[],
): AuditFeedState {
  return { ...feed, loading: false, error, refused };
}

/** The first page of a view has been read, in the window the view already had if it had one. */
export function withFirstPage(
  feed: AuditFeedState,
  range: AuditRange,
  page: AuditLogPage & Envelope,
): AuditFeedState {
  const window = feed.window ?? auditWindow(range, page.now);
  return {
    ...feed,
    window,
    rows: page.rows,
    nextCursor: page.nextCursor,
    loading: false,
    answeredAt: page.now,
    readUpTo: window.to,
  };
}

/** The page after `nextCursor` has been read. */
export function withNextPage(feed: AuditFeedState, page: AuditLogPage): AuditFeedState {
  const loaded = new Set(feed.rows.map(({ id }) => id));
  const unseen = page.rows.filter(({ id }) => !loaded.has(id));
  // The window can have moved on while the page was on its way.
  const inside = unseen.filter((row) => row.occurredAt >= feed.window!.from);
  const room = MAX_LOADED_ROWS - feed.rows.length - feed.waiting.length;
  const added = inside.slice(0, Math.max(0, room));
  const shown = new Set(added.map(({ id }) => id));
  const rows = [...feed.rows, ...added];
  const last = rows.at(-1);
  let { nextCursor } = page;
  if (last && added.length < inside.length) nextCursor = positionOf(last);
  else if (feed.sort === 'desc' && inside.length < unseen.length) nextCursor = null;
  return {
    ...feed,
    rows,
    waiting: feed.waiting.filter(({ id }) => !shown.has(id)),
    nextCursor,
    loading: false,
    error: null,
  };
}

/** New events as `withLiveRows` takes them. */
export type LiveRows = {
  /** Where the request started, some time before `readUpTo`. */
  since: string;
  /** Every event after `since`, or only the newest of them, newest first. */
  rows: AuditLogRow[];
  isComplete: boolean;
  now: string;
};

/**
 * The events since `readUpTo` have been read. Those the list does not hold yet wait until
 * `withCaughtUp`, except that with pages still to load, sorted oldest first, those that
 * belong among `rows` join them. Must not overlap with the request for a page: an event
 * that commits between the two could be left to the other by each.
 */
export function withLiveRows(feed: AuditFeedState, live: LiveRows): AuditFeedState {
  const { rows, waiting, sort, nextCursor } = feed;
  const held = new Set([...rows, ...waiting].map(({ id }) => id));
  const isAsc = sort === 'asc';
  const last = rows.at(-1);
  const oldestWaiting = waiting.at(isAsc ? 0 : -1);
  // The next page starts after the last row, so it does not bring what committed late before it.
  const isPassed = (row: AuditLogRow) =>
    isAsc && nextCursor !== null && last !== undefined && !isNewer(row, last);
  const added = live.rows.filter((row) => {
    if (held.has(row.id) || isBeyondOldest(feed, row)) return false;
    // It is one of those let go, or lies among them.
    if (feed.letGo > 0 && oldestWaiting && !isNewer(row, oldestWaiting)) return false;
    // Oldest first, the pages to load bring the rest of the window.
    return !isAsc || nextCursor === null || isPassed(row) || row.occurredAt > feed.window!.to;
  });
  const passed = added.filter(isPassed);
  const fresh = inOrder(
    added.filter((row) => !isPassed(row)),
    sort,
  );
  const next: AuditFeedState = {
    ...feed,
    rows: passed.length > 0 ? inOrder([...rows, ...passed], sort) : rows,
    joined: feed.joined + passed.length,
    readUpTo: live.now,
    isCaughtUp: true,
    liveError: null,
  };
  if (fresh.length > 0) next.waiting = inOrder([...waiting, ...fresh], sort);
  return withinLimit(live.isComplete ? next : withUnread(next, live));
}

/** Of the events after `since` only the newest were read, so what lies before them is unsure. */
function withUnread(feed: AuditFeedState, { rows: read, since }: LiveRows): AuditFeedState {
  const { rows, waiting, sort, nextCursor } = feed;
  const isAsc = sort === 'asc';
  const firstRead = read.at(-1)!;
  const isRead = (row: AuditLogRow) => !isNewer(firstRead, row);
  // All that was not read lies where unloaded events are known to lie.
  if (isBeyondOldest(feed, firstRead)) return feed;
  const oldestWaiting = waiting.at(isAsc ? 0 : -1);
  if (feed.letGo > 0 && oldestWaiting && isRead(oldestWaiting)) return feed;

  const kept = newest(waiting.filter(isRead), WAITING_AFTER_CUT, sort);
  if (kept.length > 0) {
    const letGo = feed.letGo + waiting.length - kept.length;
    return { ...feed, waiting: kept, letGo: Math.max(1, letGo) };
  }
  // Nothing waits that the list could start again with, so it gives up its unsure part.
  const held = { ...feed, waiting: [], letGo: 0 };
  if (isAsc && nextCursor !== null) {
    const sure = rows.filter((row) => row.occurredAt < since);
    if (sure.length === rows.length) return held;
    const again = auditCursor({ occurredAt: since, id: '0' });
    return { ...held, rows: sure, ...NOTHING_TO_LOAD, nextCursor: again };
  }
  const sure = rows.filter(isRead);
  if (isAsc) return { ...held, rows: sure, isCut: true };
  return { ...held, rows: sure, ...NOTHING_TO_LOAD, nextCursor: positionOf(firstRead) };
}

/**
 * The list follows its newest end: the window moves up to `now`, or up to where new events
 * have been read if that is not up to date. What waits joins the rows, and what is older
 * than the window leaves. Where unloaded events lie between the two, the list starts again
 * at the oldest that waits.
 */
export function withCaughtUp(feed: AuditFeedState, range: AuditRange, now: string): AuditFeedState {
  const { rows, waiting, sort, nextCursor } = feed;
  const window = nextWindow(feed, range, now);
  const isAsc = sort === 'asc';
  let next: AuditFeedState = { ...feed, window, isWindowMoved: true, waiting: [], letGo: 0 };
  if (waiting.length > 0) {
    const oldest = waiting.at(isAsc ? 0 : -1)!;
    const isApart =
      (feed.letGo > 0 && !isBeyondOldest(feed, oldest)) || (isAsc && nextCursor !== null);
    // The pages still to load bring the ones beyond the oldest row.
    const joining = isApart ? waiting : waiting.filter((row) => !isBeyondOldest(feed, row));
    next.joined += joining.length;
    if (!isApart) next.rows = inOrder([...rows, ...joining], sort);
    else {
      // Some can be older than a few of the rows, having committed late.
      const between = rows.filter((row) => isNewer(row, oldest));
      const kept = inOrder([...between, ...waiting], sort);
      next = { ...next, ...NOTHING_TO_LOAD, rows: kept, isCut: isAsc };
      if (!isAsc) next.nextCursor = positionOf(oldest);
    }
  }

  const inside = next.rows.filter((row) => row.occurredAt >= window.from);
  if (inside.length < next.rows.length) {
    // All that is older than a row that leaves is outside the window too.
    next = { ...next, rows: inside, ...(isAsc ? { isCut: false } : NOTHING_TO_LOAD) };
  }
  return next.rows.length > MAX_LOADED_ROWS ? withNewestRows(next, ROWS_AFTER_CUT) : next;
}

/** The window `withCaughtUp` moves to. */
export function nextWindow(
  { window, isCaughtUp, readUpTo }: AuditFeedState,
  range: AuditRange,
  now: string,
): AuditSpan {
  const reached = isCaughtUp ? now : readUpTo!;
  return auditWindow(range, reached > window!.to ? reached : window!.to);
}

/** Live has been turned off: the list stays as it is, and what waits is read again later. */
export function withLiveStopped(feed: AuditFeedState): AuditFeedState {
  const { window, readUpTo } = feed;
  if (window === null || readUpTo === null) return feed;
  return {
    ...feed,
    waiting: [],
    letGo: 0,
    readUpTo: readUpTo < window.to ? readUpTo : window.to,
    isCaughtUp: false,
    liveError: null,
  };
}

/**
 * Too many events are held, so the oldest go: first from the list, and once little of it is
 * left, from the ones that wait, which stay counted.
 */
function withinLimit(feed: AuditFeedState): AuditFeedState {
  if (feed.rows.length + feed.waiting.length <= MAX_LOADED_ROWS) return feed;
  const waiting = newest(feed.waiting, WAITING_AFTER_CUT, feed.sort);
  return {
    ...withNewestRows(feed, ROWS_AFTER_CUT - waiting.length),
    waiting,
    letGo: feed.letGo + feed.waiting.length - waiting.length,
  };
}

/** Keep this many of the rows. The list ends, or begins, where the oldest of them is. */
function withNewestRows(feed: AuditFeedState, limit: number): AuditFeedState {
  if (feed.rows.length <= limit) return feed;
  const rows = newest(feed.rows, limit, feed.sort);
  if (feed.sort === 'asc') return { ...feed, rows, isCut: true };
  return { ...feed, rows, ...NOTHING_TO_LOAD, nextCursor: positionOf(rows.at(-1)!) };
}

/** Whether an event lies beyond the oldest row, where more of the log is not loaded. */
function isBeyondOldest({ rows, sort, isCut, nextCursor }: AuditFeedState, row: AuditLogRow) {
  const isAsc = sort === 'asc';
  const oldest = (isAsc ? isCut : nextCursor !== null) ? rows.at(isAsc ? 0 : -1) : undefined;
  return oldest !== undefined && !isNewer(row, oldest);
}

const positionOf = ({ occurredAt, id }: AuditLogRow) => auditCursor({ occurredAt, id });

type AuditPosition = Pick<AuditLogRow, 'occurredAt' | 'id'>;

/** The log's order: by time, then by id. Instants are all written alike, so text compares. */
export function isNewer(a: AuditPosition, b: AuditPosition): boolean {
  return a.occurredAt === b.occurredAt ? BigInt(a.id) > BigInt(b.id) : a.occurredAt > b.occurredAt;
}

function inOrder(rows: AuditLogRow[], sort: AuditView['sort']): AuditLogRow[] {
  const newestFirst = rows.toSorted((a, b) => (isNewer(a, b) ? -1 : 1));
  return sort === 'desc' ? newestFirst : newestFirst.reverse();
}

const newest = (rows: AuditLogRow[], limit: number, sort: AuditView['sort']): AuditLogRow[] =>
  sort === 'desc' ? rows.slice(0, limit) : rows.slice(-limit);
