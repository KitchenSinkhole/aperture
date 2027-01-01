'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  AuditLogEvent,
  AuditLogPage,
  AuditLogRow,
  AuditQueryError,
  AuditSuggestion,
  AuditSummary,
} from '@/types';

/**
 * The most rows the page holds. A log can have millions, and every loaded one costs
 * memory and table rows for as long as the page is open.
 */
export const MAX_LOADED_ROWS = 2000;

type Answer<T> =
  | { data: T; error: null; errors?: undefined }
  /** `errors` says which parts of the view or query the API refused. */
  | { data: null; error: string; errors?: AuditQueryError[] };

/** What the routes that read events add to their data. */
type Envelope = { now: string; actorsHidden?: true };

async function getAudit<T>(url: string, signal?: AbortSignal): Promise<Answer<T>> {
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
      error: json.error ?? 'Failed to load the audit log.',
      errors: json.errors,
    };
  } catch {
    return { data: null, error: 'Failed to load the audit log.' };
  }
}

/** The answer to one GET, or nulls while it is pending. A null URL requests nothing. */
function useAuditGet<T>(url: string | null) {
  const [settled, setSettled] = useState<(Answer<T> & { url: string }) | null>(null);

  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    void getAudit<T>(url, controller.signal).then((answer) => {
      if (!controller.signal.aborted) setSettled({ ...answer, url });
    });
    return () => controller.abort();
  }, [url]);

  return settled?.url === url ? settled : { data: null, error: null };
}

/** Counts over the whole view, however many of its rows are loaded. */
export function useAuditSummary(mapId: string, params: string | null) {
  return useAuditGet<AuditSummary & Envelope>(
    params === null ? null : `/api/map/${mapId}/audit/summary?${params}`,
  );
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
export function useAuditEvent(mapId: string, eventId: string) {
  return useAuditGet<AuditLogEvent & Envelope>(`/api/map/${mapId}/audit/events/${eventId}`);
}

type Feed = {
  /** The request these rows answer. Rows of any other are never shown. */
  key: string;
  rows: AuditLogRow[];
  nextCursor: string | null;
  loading: boolean;
  error: string | null;
  /** The parts of the view the API refused, if that is why there are no rows. */
  refused: AuditQueryError[];
  /** Null until an answer has said. An error does not. */
  actorsHidden: boolean | null;
};

/**
 * The rows of a view, a page at a time. `params` are the API's parameters for the view;
 * null requests nothing. `loadMore` is null when there is nothing to load now: a page is
 * pending, the last one failed, the view has ended, or the page holds all it may.
 */
export function useAuditFeed(mapId: string, params: string | null) {
  const [attempt, setAttempt] = useState(0);
  const key = `${attempt} ${params}`;
  const pageUrl = `/api/map/${mapId}/audit/events?${params}`;
  const pending: Omit<Feed, 'actorsHidden'> = {
    key,
    rows: [],
    nextCursor: null,
    loading: params !== null,
    error: null,
    refused: [],
  };
  const [stored, setStored] = useState<Feed>({ ...pending, actorsHidden: null });
  // Blackout does not depend on the view, so the last answer holds until the next one.
  const { actorsHidden } = stored;
  const feed = stored.key === key ? stored : pending;

  useEffect(() => {
    if (params === null) return;
    const controller = new AbortController();
    void getAudit<AuditLogPage & Envelope>(pageUrl, controller.signal).then(
      ({ data, error, errors }) => {
        if (controller.signal.aborted) return;
        setStored((previous) => ({
          key,
          rows: data?.rows ?? [],
          nextCursor: data?.nextCursor ?? null,
          loading: false,
          error,
          refused: errors ?? [],
          actorsHidden: data ? !!data.actorsHidden : previous.actorsHidden,
        }));
      },
    );
    return () => controller.abort();
  }, [params, pageUrl, key]);

  const { nextCursor } = feed;
  const loadNext = useCallback(async () => {
    if (nextCursor === null) return;
    // The list can be replaced, or already have grown, while a page is on its way.
    const ifStillNext = (change: (feed: Feed) => Feed) =>
      setStored((s) => (s.key === key && s.nextCursor === nextCursor ? change(s) : s));

    ifStillNext((s) => ({ ...s, loading: true, error: null }));
    const { data, error } = await getAudit<AuditLogPage & Envelope>(
      `${pageUrl}&cursor=${encodeURIComponent(nextCursor)}`,
    );
    ifStillNext((s) =>
      data
        ? {
            ...s,
            rows: [...s.rows, ...data.rows],
            nextCursor: data.nextCursor,
            loading: false,
            actorsHidden: s.actorsHidden || !!data.actorsHidden,
          }
        : { ...s, loading: false, error },
    );
  }, [key, nextCursor, pageUrl]);

  const isFull = nextCursor !== null && feed.rows.length >= MAX_LOADED_ROWS;
  const canLoad = nextCursor !== null && !feed.loading && feed.error === null && !isFull;
  return {
    rows: feed.rows,
    loading: feed.loading,
    error: feed.error,
    refused: feed.refused,
    actorsHidden,
    isFull,
    loadMore: canLoad ? loadNext : null,
    retry: nextCursor === null ? () => setAttempt((n) => n + 1) : loadNext,
  };
}
