'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AuditLogEvent, AuditLogPage, AuditLogRow, AuditSummary } from '@/types';

/**
 * The most rows the page holds. A log can have millions, and every loaded one costs
 * memory and table rows for as long as the page is open.
 */
export const MAX_LOADED_ROWS = 2000;

type Answer<T> = { data: T; error: null } | { data: null; error: string };

/** What every audit route adds to its data. */
type Envelope = { now: string; actorsHidden?: true };

async function getAudit<T>(url: string, signal?: AbortSignal): Promise<Answer<T & Envelope>> {
  try {
    const res = await fetch(url, { signal });
    const json = (await res.json()) as { ok: boolean; data?: T & Envelope; error?: string };
    if (json.ok && json.data) return { data: json.data, error: null };
    return { data: null, error: json.error ?? 'Failed to load the audit log.' };
  } catch {
    return { data: null, error: 'Failed to load the audit log.' };
  }
}

/** The answer to one GET, or nulls while it is pending. A null URL requests nothing. */
function useAuditGet<T>(url: string | null) {
  const [settled, setSettled] = useState<(Answer<T & Envelope> & { url: string }) | null>(null);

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
  return useAuditGet<AuditSummary>(
    params === null ? null : `/api/map/${mapId}/audit/summary?${params}`,
  );
}

/** One event with everything stored about it. */
export function useAuditEvent(mapId: string, eventId: string) {
  return useAuditGet<AuditLogEvent>(`/api/map/${mapId}/audit/events/${eventId}`);
}

type Feed = {
  /** The request these rows answer. Rows of any other are never shown. */
  key: string;
  rows: AuditLogRow[];
  nextCursor: string | null;
  loading: boolean;
  error: string | null;
  actorsHidden: boolean;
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
  const pending: Feed = {
    key,
    rows: [],
    nextCursor: null,
    loading: params !== null,
    error: null,
    actorsHidden: false,
  };
  const [stored, setStored] = useState(pending);
  const feed = stored.key === key ? stored : pending;

  useEffect(() => {
    if (params === null) return;
    const controller = new AbortController();
    void getAudit<AuditLogPage>(pageUrl, controller.signal).then(({ data, error }) => {
      if (controller.signal.aborted) return;
      setStored({
        key,
        rows: data?.rows ?? [],
        nextCursor: data?.nextCursor ?? null,
        loading: false,
        error,
        actorsHidden: data?.actorsHidden ?? false,
      });
    });
    return () => controller.abort();
  }, [params, pageUrl, key]);

  const { nextCursor } = feed;
  const loadNext = useCallback(async () => {
    if (nextCursor === null) return;
    // The list can be replaced, or already have grown, while a page is on its way.
    const ifStillNext = (change: (feed: Feed) => Feed) =>
      setStored((s) => (s.key === key && s.nextCursor === nextCursor ? change(s) : s));

    ifStillNext((s) => ({ ...s, loading: true, error: null }));
    const { data, error } = await getAudit<AuditLogPage>(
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
    actorsHidden: feed.actorsHidden,
    isFull,
    loadMore: canLoad ? loadNext : null,
    retry: nextCursor === null ? () => setAttempt((n) => n + 1) : loadNext,
  };
}
