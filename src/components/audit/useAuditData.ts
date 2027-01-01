'use client';

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  EMPTY_FEED,
  MAX_LOADED_ROWS,
  emptied,
  nextWindow,
  withAnswer,
  withCaughtUp,
  withFailure,
  withFirstPage,
  withLiveRows,
  withLiveStopped,
  withNextPage,
  type AuditFeedState,
  type AuditReading,
  type Envelope,
  type LiveRows,
} from '@/components/audit/auditFeedState';
import { auditCursor, parseAuditView, serializeAuditView } from '@/lib/map/auditQuery';
import { mapUpdateLoadSchema } from '@/lib/realtime/protocol';
import {
  useMapSubscription,
  useRealtimeEvents,
  useReconnectResync,
} from '@/lib/realtime/useRealtime';
import type {
  AuditLogEvent,
  AuditLogPage,
  AuditLogRow,
  AuditQueryError,
  AuditSpan,
  AuditSuggestion,
  AuditSummary,
  AuditTrace,
  AuditTraceType,
  AuditView,
} from '@/types';

/**
 * How far before the last answer a request for new events starts. An event gets its time
 * before it commits, so a slow one can appear behind events that were already read.
 */
const LATE_COMMIT_MS = 30_000;

/** The most events per request the API gives. */
const LIVE_PAGE = 200;

/** How long live events wait to be counted. Counts over a long range take a second or more. */
const RECOUNT_MS = 30_000;

/** The most bars the API draws. Less than one of them passing would hardly show. */
const MAX_BUCKETS = 60;

/** Events that leave a rolling window within this time leave together. */
const MIN_ROLL_MS = 250;

/** The longest `setTimeout` can wait; anything more fires at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

type Answer<T> =
  | { data: T; error: null; errors?: undefined }
  /** `errors` says which parts of the view or query the API refused. */
  | { data: null; error: string; errors?: AuditQueryError[] };

async function getAudit<T>(
  url: string,
  signal?: AbortSignal,
  failure = 'Failed to load the audit log.',
): Promise<Answer<T>> {
  try {
    const res = await fetch(url, { signal });
    const json = (await res.json()) as {
      ok: boolean;
      data?: T;
      error?: string;
      errors?: AuditQueryError[];
    };
    if (json.ok && json.data) return { data: json.data, error: null };
    return {
      data: null,
      error: json.error ?? failure,
      errors: json.errors,
    };
  } catch {
    return { data: null, error: failure };
  }
}

const getTrace = <T>(url: string, signal?: AbortSignal) =>
  getAudit<T>(url, signal, 'Failed to load this lifespan.');

type Ask = <T>(url: string, signal?: AbortSignal) => Promise<Answer<T & Envelope>>;

/**
 * What holds one reading of the page together. Everything the page shows is asked for with
 * `ask`, and shown only while `id` is the one it was asked under. Once an answer shows that
 * Blackout started or lifted since another was given, `id` counts up, and with it `ask`
 * changes, so that everything is asked for again. This ends, as all that is asked for after
 * the change gets the same answer.
 */
export function useAuditReading() {
  const [reading, setReading] = useState<AuditReading>({
    id: 0,
    answered: null,
    actorsHidden: null,
  });
  const { id, actorsHidden } = reading;
  const ask: Ask = useCallback(
    async <T>(url: string, signal?: AbortSignal) => {
      const answer = await getAudit<T & Envelope>(url, signal);
      const { data } = answer;
      if (data && !signal?.aborted) setReading((r) => withAnswer(r, id, !!data.actorsHidden));
      return answer;
    },
    [id],
  );
  const reload = useCallback(() => setReading((r) => ({ ...r, id: r.id + 1, answered: null })), []);
  return { id, actorsHidden, ask, reload };
}

/**
 * The answer to one GET, or nulls while it is pending. A null URL requests nothing. The
 * last answer stands until the next one while `key` is the same, and a new `version` asks
 * again. The answer comes with the version it was asked for.
 */
function useAuditGet<T, V = null>(
  url: string | null,
  {
    ask = getAudit,
    key = url,
    version = null,
  }: {
    ask?: <D>(url: string, signal?: AbortSignal) => Promise<Answer<D>>;
    key?: string | null;
    version?: V | null;
  } = {},
) {
  const [settled, setSettled] = useState<
    (Answer<T> & { key: string | null; version: V | null }) | null
  >(null);

  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    void ask<T>(url, controller.signal).then((answer) => {
      if (!controller.signal.aborted) setSettled({ ...answer, key, version });
    });
    return () => controller.abort();
  }, [url, ask, key, version]);

  return url !== null && settled?.key === key
    ? settled
    : { data: null, error: null, version: null };
}

/** What counts were last asked for: how many live events had joined, and in which window. */
type Counted = { key: string; joined: number; window: AuditSpan | null };
const NOT_COUNTED: Counted = { key: '', joined: 0, window: null };

/**
 * Counts over the whole view, however many of its rows are loaded. `params` is the view
 * without its sort. While `feed` follows new events they are read again some time after one
 * has joined, and as the window moves on, but no more often than a bar of the histogram
 * passes. `now` of a preset is the end of the window they cover. A list that is read afresh
 * is counted afresh with it, also when the same view was counted before.
 */
export function useAuditSummary(
  mapId: string,
  { ask }: ReturnType<typeof useAuditReading>,
  params: string | null,
  feed: Pick<
    ReturnType<typeof useAuditFeed>,
    | 'joined'
    | 'window'
    | 'windowId'
    | 'isWindowMoved'
    | 'hasMovingStart'
    | 'isLive'
    | 'isRolling'
    | 'catchUp'
  >,
) {
  const key = String(feed.windowId);
  const [stored, setCounted] = useState(NOT_COUNTED);
  const counted = stored.key === key ? stored : NOT_COUNTED;

  const { window, isRolling, hasMovingStart } = feed;
  const hasJoined = feed.joined !== counted.joined;
  const hasMoved = hasMovingStart && feed.isWindowMoved && window?.to !== counted.window?.to;
  let delay: number | null = null;
  if (hasJoined) delay = isRolling ? RECOUNT_MS : 0;
  else if (hasMoved || (hasMovingStart && isRolling)) {
    const length = window ? Date.parse(window.to) - Date.parse(window.from) : 0;
    const bucketMs = Math.ceil((length + 1) / 1000 / MAX_BUCKETS) * 1000;
    delay = feed.isLive ? Math.max(RECOUNT_MS, bucketMs) : 0;
  }
  const count = useEffectEvent(() => {
    const reached = isRolling ? feed.catchUp() : window;
    setCounted({ key, joined: feed.joined, window: hasMovingStart ? reached : null });
  });
  // Not restarted by more events, or a busy map would never be counted.
  useEffect(() => {
    if (delay === null) return;
    return waitUntil(Date.now() + delay, () => count());
  }, [delay, key, counted]);

  const view = new URLSearchParams(params ?? '');
  if (counted.window) {
    view.delete('range');
    view.set('from', counted.window.from);
    view.set('to', counted.window.to);
  }
  const { data, error, version } = useAuditGet<AuditSummary & Envelope, Counted>(
    params === null ? null : `/api/map/${mapId}/audit/summary?${view}`,
    { ask, key, version: counted },
  );
  return { data: data && version?.window ? { ...data, now: version.window.to } : data, error };
}

/** How many events a view has. */
export function useAuditTotal(mapId: string, ask: Ask, params: string) {
  const { data, error } = useAuditGet<AuditSummary & Envelope>(
    `/api/map/${mapId}/audit/summary?${params}`,
    { ask },
  );
  return { total: data && data.total, error };
}

/** Values for a filter that is being typed. `params` is what the suggest route takes. */
export function useAuditSuggestions(mapId: string, params: string | null) {
  return useAuditGet<AuditSuggestion[]>(
    params === null ? null : `/api/map/${mapId}/audit/suggest?${params}`,
  );
}

/**
 * Whether Blackout hides actors, read from the smallest page of events, for when no view
 * has been answered. `actorsHidden` is null while that is pending, failed or not asked.
 */
export function useAuditActorsHidden(mapId: string, isAsked: boolean) {
  const { data, error } = useAuditGet<AuditLogPage & Envelope>(
    isAsked ? `/api/map/${mapId}/audit/events?q=&limit=1` : null,
  );
  return { actorsHidden: data && !!data.actorsHidden, error };
}

/** One event with everything stored about it. */
export function useAuditEvent(mapId: string, ask: Ask, eventId: string) {
  return useAuditGet<AuditLogEvent & Envelope>(`/api/map/${mapId}/audit/events/${eventId}`, {
    ask,
  });
}

/**
 * The lifespan of one entity. One answer is all there is to show, so it is always of one
 * state of Blackout. The last one stands until the next, for which `isLoading` is set.
 */
export function useAuditTrace(
  mapId: string,
  subject: { type: AuditTraceType; id: string },
  include: { signatures: boolean; nearby: boolean },
) {
  const [attempt, setAttempt] = useState(0);
  const params = new URLSearchParams(subject);
  if (!include.signatures) params.set('signatures', 'off');
  if (include.nearby) params.set('nearby', 'on');
  const asked = `${attempt} ${params}`;
  const { data, error, version } = useAuditGet<AuditTrace & Envelope, string>(
    `/api/map/${mapId}/audit/trace?${params}`,
    { ask: getTrace, key: `${mapId} ${subject.type} ${subject.id}`, version: asked },
  );
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, error, isLoading: version !== asked, retry };
}

/**
 * The rows of a view, a page at a time. `params` are the API's parameters for the view;
 * null requests nothing. `loadMore` is null when there is nothing to load now: a page is
 * pending, the last one failed, the view has ended, or the page holds all it may.
 *
 * With `wantsLive`, new events are fetched when the map reports a change, and wait until
 * `catchUp`. While the newest end of the list is in view, the window of a preset rolls on.
 */
export function useAuditFeed(
  mapId: string,
  { id, ask, reload }: ReturnType<typeof useAuditReading>,
  params: string | null,
  wantsLive: boolean,
) {
  const [feed, setFeed] = useState(EMPTY_FEED);
  const eventsUrl = `/api/map/${mapId}/audit/events`;
  const view = useMemo(() => parseAuditView(new URLSearchParams(params ?? '')).view, [params]);
  const { sort, range } = view;
  const end = 'preset' in range ? null : range.to;
  const viewKey = params === null ? '' : `${id} ${serializeAuditView({ ...view, sort: 'desc' })}`;
  const key = params === null ? '' : `${viewKey} ${sort}`;
  // At once, so that a view come back to never finds what was kept when it was left.
  if (feed.key !== key) {
    // Live reads what this list lacks up to now, but not once the range has ended.
    const isBehind = wantsLive && end !== null && feed.window !== null && feed.window.to < end;
    const next = emptied(feed, { viewKey, key, sort }, !isBehind);
    setFeed({ ...next, loading: params !== null });
  }
  const { visit, rows, waiting, window, nextCursor, answeredAt } = feed;
  /** Changes the list unless it has started over since. */
  const update = useCallback(
    (change: (feed: AuditFeedState) => AuditFeedState) =>
      setFeed((feed) => (feed.visit === visit ? change(feed) : feed)),
    [visit],
  );
  const latest = useRef(feed);
  useEffect(() => {
    latest.current = feed;
  });

  // The server's clock, as far ahead of the browser's as it was at the last answer.
  const clockAhead = useRef(0);
  const readClock = (now: string) => {
    clockAhead.current = Date.parse(now) - Date.now();
  };

  useEffect(() => {
    if (params === null) return;
    const controller = new AbortController();
    const { window } = latest.current;
    const asked = window ? windowParams(view, window) : params;
    void ask<AuditLogPage>(`${eventsUrl}?${asked}`, controller.signal).then((answer) => {
      if (controller.signal.aborted) return;
      const { data, error, errors } = answer;
      if (data) readClock(data.now);
      update((feed) =>
        data ? withFirstPage(feed, view.range, data) : withFailure(feed, error, errors ?? []),
      );
    });
    return () => controller.abort();
  }, [params, eventsUrl, ask, view, update]);

  // A page and new events are never read at once (see `withLiveRows`).
  const turns = useRef<{ visit: number; last: Promise<unknown> } | null>(null);
  const inTurn = useCallback(
    <T>(request: () => Promise<T>): Promise<T> => {
      const last = turns.current?.visit === visit ? turns.current.last : Promise.resolve();
      const turn = last.then(request);
      turns.current = { visit, last: turn };
      return turn;
    },
    [visit],
  );

  const loadNext = useCallback(async () => {
    if (nextCursor === null || window === null) return;
    // The list can be replaced, or already have grown, while a page is on its way.
    const ifStillNext = (change: (feed: AuditFeedState) => AuditFeedState) =>
      update((feed) => (feed.nextCursor === nextCursor ? change(feed) : feed));

    ifStillNext((s) => ({ ...s, loading: true, error: null }));
    const params = windowParams(view, window);
    params.set('cursor', nextCursor);
    const { data, error } = await inTurn(() => ask<AuditLogPage>(`${eventsUrl}?${params}`));
    ifStillNext((s) => (data ? withNextPage(s, data) : { ...s, loading: false, error }));
  }, [nextCursor, window, view, eventsUrl, ask, inTurn, update]);

  const hasEnded = useHasPassed(end, answeredAt);
  // By the server's clock, which is unknown until the view has been answered.
  const canFollow = end === null || (answeredAt !== null && !hasEnded);
  const isLive = wantsLive && canFollow;
  const readNew = useCallback(
    async (signal: AbortSignal) => {
      const { readUpTo } = latest.current;
      if (latest.current.visit !== visit || readUpTo === null) return;
      const url = `${eventsUrl}?${serializeAuditView({ ...view, sort: 'desc' })}`;
      const { data, error } = await inTurn(() => getRowsSince(ask, url, readUpTo, signal));
      if (signal.aborted) return;
      if (data) readClock(data.now);
      update((feed) =>
        data ? withLiveRows(feed, data) : { ...feed, liveError: error, isCaughtUp: false },
      );
    },
    [visit, view, eventsUrl, ask, inTurn, update],
  );
  const retryLive = useOnMapChange(mapId, isLive && answeredAt !== null, readNew);
  useEffect(() => {
    if (!wantsLive) return;
    return () => setFeed(withLiveStopped);
  }, [wantsLive]);

  const catchUp = useCallback(() => {
    const now = new Date(Date.now() + clockAhead.current).toISOString();
    update((feed) => withCaughtUp(feed, view.range, now));
    return latest.current.window && nextWindow(latest.current, view.range, now);
  }, [view, update]);

  const [isNewestSeen, setIsNewestSeen] = useState(false);
  const isAtNewest = isNewestSeen && (sort === 'desc' || nextCursor === null);
  const isRolling = isLive && isAtNewest && feed.isCaughtUp;
  const hasMovingStart = 'preset' in range && range.preset !== 'all';
  const nextToLeave = isRolling && hasMovingStart ? rows.at(sort === 'desc' ? -1 : 0) : undefined;
  const leavesFrom = nextToLeave?.occurredAt;
  useEffect(() => {
    if (leavesFrom === undefined || window === null) return;
    const length = Date.parse(window.to) - Date.parse(window.from);
    const leavesAt = Date.parse(leavesFrom) + length + 1 - clockAhead.current;
    return waitUntil(Math.max(leavesAt, Date.now() + MIN_ROLL_MS), catchUp);
  }, [leavesFrom, window, catchUp]);

  const isFull = nextCursor !== null && rows.length + waiting.length >= MAX_LOADED_ROWS;
  const canLoad = nextCursor !== null && !feed.loading && feed.error === null && !isFull;
  return {
    rows,
    loading: feed.loading,
    error: feed.error,
    refused: feed.refused,
    isCut: feed.isCut,
    isFull,
    loadMore: canLoad ? loadNext : null,
    retry: nextCursor === null ? reload : loadNext,
    canFollow,
    isLive,
    isRolling,
    /** The list shows its newest end, where new events join at once. */
    isAtNewest,
    setIsNewestSeen,
    waitingCount: waiting.length + feed.letGo,
    /** There can be more than `waitingCount` says. */
    hasMoreWaiting: feed.letGo > 0,
    catchUp,
    window,
    windowId: feed.windowId,
    isWindowMoved: feed.isWindowMoved,
    hasMovingStart,
    joined: feed.joined,
    liveError: feed.liveError,
    retryLive,
  };
}

/** The API's parameters for the part of a view that lies in a window. */
const windowParams = (view: AuditView, { from, to }: AuditSpan): URLSearchParams =>
  serializeAuditView({ ...view, range: { from, to } });

/** The events committed since an answer was given at `since`: all, or the newest that fit. */
async function getRowsSince(
  ask: Ask,
  url: string,
  since: string,
  signal: AbortSignal,
): Promise<Answer<LiveRows>> {
  const start = new Date(Math.max(0, Date.parse(since) - LATE_COMMIT_MS)).toISOString();
  const after = encodeURIComponent(auditCursor({ occurredAt: start, id: '0' }));
  const rows: AuditLogRow[] = [];
  let now: string | null = null;
  let cursor: string | null = null;
  do {
    const position: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
    const answer: Answer<AuditLogPage & Envelope> = await ask<AuditLogPage>(
      `${url}&after=${after}&limit=${LIVE_PAGE}${position}`,
      signal,
    );
    if (answer.data === null) return answer;
    rows.push(...answer.data.rows);
    // The first page's clock: later events are newer than every page.
    now ??= answer.data.now;
    cursor = answer.data.nextCursor;
  } while (cursor !== null && rows.length < MAX_LOADED_ROWS);
  return { data: { rows, now, isComplete: cursor === null, since: start }, error: null };
}

/**
 * While `isOn`, calls `readNew` at once and again when the map reports a change or the
 * connection was lost for a while. Changes during a call make one more call after it. Its
 * signal aborts once the answer is not wanted any more.
 *
 * @returns what calls it by hand.
 */
function useOnMapChange(
  mapId: string,
  isOn: boolean,
  readNew: (signal: AbortSignal) => Promise<void>,
) {
  const request = useRef(() => {});
  useEffect(() => {
    if (!isOn) return;
    const controller = new AbortController();
    const { signal } = controller;
    let isBusy = false;
    let isAsked = false;
    const run = async () => {
      isAsked = true;
      if (isBusy) return;
      isBusy = true;
      while (isAsked && !signal.aborted) {
        isAsked = false;
        await readNew(signal);
      }
      isBusy = false;
    };
    request.current = () => void run();
    void run();
    return () => {
      controller.abort();
      request.current = () => {};
    };
  }, [isOn, readNew]);

  useMapSubscription(isOn ? Number(mapId) : null);
  useRealtimeEvents((envelope) => {
    if (envelope.task !== 'mapUpdate') return;
    // Not the whole load: an event this page cannot read is still a change.
    const load = mapUpdateLoadSchema.pick({ mapId: true }).safeParse(envelope.load);
    if (load.success && load.data.mapId === Number(mapId)) request.current();
  });
  useReconnectResync(() => request.current());
  return useCallback(() => request.current(), []);
}

/** Whether a time has passed by the server's clock, which read `now` a moment ago. */
function useHasPassed(time: string | null, now: string | null): boolean {
  const [passed, setPassed] = useState<string | null>(null);
  useEffect(() => {
    if (time === null || now === null || time <= now) return;
    return waitUntil(Date.now() + Date.parse(time) - Date.parse(now), () => setPassed(time));
  }, [time, now]);
  return time !== null && now !== null && (time <= now || passed === time);
}

/** Calls `then` once the browser's clock reads `at`. @returns what calls it off. */
function waitUntil(at: number, then: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    const left = at - Date.now();
    if (left > MAX_TIMEOUT_MS) timer = setTimeout(wait, MAX_TIMEOUT_MS);
    else timer = setTimeout(then, left);
  };
  wait();
  return () => clearTimeout(timer);
}
