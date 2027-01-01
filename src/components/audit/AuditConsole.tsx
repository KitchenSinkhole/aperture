'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowDownUp } from 'lucide-react';
import { AuditDetailPanel } from '@/components/audit/AuditDetailPanel';
import { AuditTable, type EditAuditQuery } from '@/components/audit/AuditTable';
import { MAX_LOADED_ROWS, useAuditFeed, useAuditSummary } from '@/components/audit/useAuditData';
import { Button } from '@/components/ui/button';
import { groupAuditBursts } from '@/lib/map/auditBursts';
import {
  parseAuditQuery,
  parseAuditView,
  serializeAuditQuery,
  serializeAuditView,
} from '@/lib/map/auditQuery';
import type { AuditView } from '@/types';

/** How far below the screen the end of the list may be when the next page is fetched. */
const LOAD_AHEAD = '800px';

/** Values of the parameters that change only how the page looks, as the API expects them. */
const PAGE_ONLY = { tz: 'eve', group: true, event: null } as const;

export interface AuditConsoleProps {
  mapId: string;
  mapName: string;
}

/** Change the view in the URL, which is the only place it is kept. */
function updateView(change: Partial<AuditView>, { replace = false } = {}) {
  const { view } = parseAuditView(new URLSearchParams(window.location.search));
  const search = serializeAuditView({ ...view, ...change }).toString();
  const url = `${window.location.pathname}${search && `?${search}`}`;
  // Next.js follows these calls, so `useSearchParams` updates without a server round trip.
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}

const editQuery: EditAuditQuery = (edit) => {
  const { view } = parseAuditView(new URLSearchParams(window.location.search));
  const { query, errors } = parseAuditQuery(view.q);
  // `query` lacks the parts with errors, so writing it back would delete them.
  if (errors.length > 0) return;
  const edited = edit(query);
  if (edited !== query) updateView({ q: serializeAuditQuery(edited) });
};

const openEvent = (event: string | null) => updateView({ event }, { replace: true });

export function AuditConsole({ mapId, mapName }: AuditConsoleProps) {
  const searchParams = useSearchParams();
  const { view, query, errors } = useMemo(() => {
    const { view, errors: viewErrors } = parseAuditView(searchParams);
    const { query, errors: queryErrors } = parseAuditQuery(view.q);
    return { view, query, errors: [...viewErrors, ...queryErrors] };
  }, [searchParams]);
  const isReadable = errors.length === 0;

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-lg font-semibold text-foreground">Audit log</h1>
        <Link href={`/map/${mapId}`} className="text-muted-foreground hover:underline">
          {mapName}
        </Link>
        {isReadable && (
          <div role="group" aria-label="Time zone" className="ml-auto flex gap-1">
            {(['eve', 'local'] as const).map((tz) => (
              <ToggleButton
                key={tz}
                isOn={view.tz === tz}
                onClick={() => updateView({ tz }, { replace: true })}
              >
                {tz === 'eve' ? 'EVE time' : 'Local'}
              </ToggleButton>
            ))}
          </div>
        )}
      </div>

      {isReadable ? (
        <AuditLog
          mapId={mapId}
          view={view}
          countsPilots={!query.filters.some((f) => f.key === 'actor')}
        />
      ) : (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4">
          <ul className="text-destructive">
            {errors.map(({ token, message }, i) => (
              <li key={i}>
                <code className="break-all">{token}</code>: {message}
              </li>
            ))}
          </ul>
          <Link href={`/map/${mapId}/audit`} className="hover:underline">
            Show the last 24 hours
          </Link>
        </div>
      )}
    </div>
  );
}

function AuditLog({
  mapId,
  view,
  countsPilots,
}: {
  mapId: string;
  view: AuditView;
  /** The pilot count ignores `actor:` filters, so it is left out while one is set. */
  countsPilots: boolean;
}) {
  const feedParams = serializeAuditView({ ...view, ...PAGE_ONLY }).toString();
  const summaryParams = serializeAuditView({ ...view, ...PAGE_ONLY, sort: 'desc' }).toString();
  const feed = useAuditFeed(mapId, feedParams);
  const summary = useAuditSummary(mapId, summaryParams);

  const { rows } = feed;
  const groups = useMemo(
    () => (view.group ? groupAuditBursts(rows) : rows.map((row) => [row])),
    [rows, view.group],
  );

  return (
    <>
      {feed.actorsHidden && (
        <p className="rounded-lg border border-border bg-muted/30 px-4 py-2 text-muted-foreground">
          Blackout is in effect. Who made each change is hidden until it lifts.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-muted-foreground">
          {summary.data ? (
            <Counts summary={summary.data} countsPilots={countsPilots} />
          ) : summary.error ? (
            'Counts are unavailable'
          ) : (
            'Counting events…'
          )}
          {rows.length > 0 &&
            ` · ${rows.length.toLocaleString('en-US')} loaded in ${groups.length.toLocaleString('en-US')} rows`}
        </p>
        <div className="ml-auto flex gap-2">
          <ToggleButton isOn={view.group} onClick={() => updateView({ group: !view.group })}>
            Group bursts
          </ToggleButton>
          <Button
            variant="outline"
            size="sm"
            onClick={() => updateView({ sort: view.sort === 'desc' ? 'asc' : 'desc' })}
          >
            <ArrowDownUp />
            {view.sort === 'desc' ? 'Newest first' : 'Oldest first'}
          </Button>
        </div>
      </div>

      <div className="flex items-start gap-3.5">
        <div className="min-w-0 flex-1">
          <div className="overflow-x-auto rounded-lg border border-border bg-card/50">
            <AuditTable
              // A new view starts with every burst closed.
              key={feedParams}
              groups={groups}
              tz={view.tz}
              selectedId={view.event}
              onSelect={openEvent}
              onEditQuery={editQuery}
            />
          </div>
          {/* Outside the scroll box above, which would cut off the observer's margin. */}
          {feed.loadMore && <LoadMoreMarker onReach={feed.loadMore} />}
          <ListEnd feed={feed} />
        </div>
        {view.event !== null && (
          <AuditDetailPanel
            key={view.event}
            mapId={mapId}
            eventId={view.event}
            loadedRow={rows.find((row) => row.id === view.event) ?? null}
            onEditQuery={editQuery}
            onClose={() => openEvent(null)}
          />
        )}
      </div>
    </>
  );
}

function Counts({
  summary,
  countsPilots,
}: {
  summary: NonNullable<ReturnType<typeof useAuditSummary>['data']>;
  countsPilots: boolean;
}) {
  const { total, buckets, facets } = summary;
  // Not `facets.action.removed`, which ignores the view's own `action:` filters.
  const removals = buckets.reduce((sum, { removed }) => sum + removed, 0);
  return (
    <>
      <span className="font-semibold text-foreground">{total.toLocaleString('en-US')}</span>
      {` ${total === 1 ? 'event' : 'events'} · ${count(removals, 'removal')}`}
      {countsPilots && facets.pilots !== null && ` · ${count(facets.pilots, 'pilot')}`}
    </>
  );
}

const count = (n: number, noun: string): string =>
  `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;

/** Calls `onReach` when it nears the screen. A new `onReach` is called even if it never left. */
function LoadMoreMarker({ onReach }: { onReach: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onReach();
      },
      { rootMargin: `0px 0px ${LOAD_AHEAD} 0px` },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [onReach]);
  return <div ref={ref} aria-hidden />;
}

function ListEnd({ feed }: { feed: ReturnType<typeof useAuditFeed> }) {
  const { rows, loading, error, isFull, loadMore, retry } = feed;
  if (error) {
    return (
      <div className="flex items-center justify-center gap-3 py-4 text-destructive">
        {error}
        <Button variant="outline" size="sm" onClick={() => void retry()}>
          Try again
        </Button>
      </div>
    );
  }
  let text = 'No more events in this view.';
  if (loading || loadMore) text = 'Loading…';
  else if (isFull) {
    text = `The list stops at ${MAX_LOADED_ROWS.toLocaleString('en-US')} events. Narrow the time range or add a filter to see the rest.`;
  } else if (rows.length === 0) {
    text = 'No events match. Widen the time range or remove a filter.';
  }
  return (
    <p role="status" className="py-4 text-center text-muted-foreground">
      {text}
    </p>
  );
}

function ToggleButton({
  isOn,
  onClick,
  children,
}: {
  isOn: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button variant={isOn ? 'default' : 'outline'} size="sm" aria-pressed={isOn} onClick={onClick}>
      {children}
    </Button>
  );
}
