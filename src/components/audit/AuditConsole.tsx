'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowDownUp } from 'lucide-react';
import { AuditDetailPanel } from '@/components/audit/AuditDetailPanel';
import { AuditFacets } from '@/components/audit/AuditFacets';
import { AuditQueryBar } from '@/components/audit/AuditQueryBar';
import { AuditZoneSwitch } from '@/components/audit/AuditRangePicker';
import { AuditTable, type EditAuditQuery } from '@/components/audit/AuditTable';
import { AuditTimeControls } from '@/components/audit/AuditTimeControls';
import { MAX_LOADED_ROWS, useAuditFeed, useAuditSummary } from '@/components/audit/useAuditData';
import { Button } from '@/components/ui/button';
import { groupAuditBursts } from '@/lib/map/auditBursts';
import {
  AUDIT_DEFAULT_QUERY,
  parseAuditQuery,
  parseAuditView,
  serializeAuditQuery,
  serializeAuditView,
} from '@/lib/map/auditQuery';
import { auditSpanAround } from '@/lib/map/auditTime';
import type { AuditView } from '@/types';

/** How far below the screen the end of the list may be when the next page is fetched. */
const LOAD_AHEAD = '800px';

/** Half the width of the range "Show ±5 min around this" sets. */
const AROUND_MINUTES = 5;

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
  if (url === `${window.location.pathname}${window.location.search}`) return;
  // Next.js follows these calls, so `useSearchParams` updates without a server round trip.
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}

const editQuery: EditAuditQuery = (edit) => {
  const { view } = parseAuditView(new URLSearchParams(window.location.search));
  const { query, errors } = parseAuditQuery(view.q);
  const edited = edit(query);
  if (edited === query) return;
  // `query` lacks the parts with errors, so they are put back. They stay last, where an
  // unclosed quote has nothing to swallow.
  const unread = errors.map(({ token }) => token);
  updateView({ q: [serializeAuditQuery(edited), ...unread].filter(Boolean).join(' ') });
};

const changeZone = (tz: AuditView['tz']) => updateView({ tz }, { replace: true });

/** Everything that happened around an instant, whatever the filters were. */
function showAround(iso: string) {
  const { range } = parseAuditView(new URLSearchParams(window.location.search)).view;
  const zoomedFrom = ('preset' in range ? undefined : range.zoomedFrom) ?? range;
  updateView({ q: '', range: { ...auditSpanAround(iso, AROUND_MINUTES), zoomedFrom } });
}

const openEvent = (event: string | null) => updateView({ event }, { replace: true });

export function AuditConsole({ mapId, mapName }: AuditConsoleProps) {
  const searchParams = useSearchParams();
  const { view, query, errors, isViewReadable } = useMemo(() => {
    const { view, errors: viewErrors } = parseAuditView(searchParams);
    const { query, errors: queryErrors } = parseAuditQuery(view.q);
    return {
      view,
      query,
      errors: [...viewErrors, ...queryErrors],
      isViewReadable: viewErrors.length === 0,
    };
  }, [searchParams]);
  const isReadable = errors.length === 0;

  // A view with an unreadable part is never requested: it would match more than was asked for.
  const { range } = view;
  const paramsFor = (change: Partial<AuditView>) =>
    serializeAuditView({
      ...view,
      ...PAGE_ONLY,
      range: 'preset' in range ? range : { from: range.from, to: range.to },
      ...change,
    }).toString();
  const feedParams = isReadable ? paramsFor({}) : null;
  const feed = useAuditFeed(mapId, feedParams);
  const summary = useAuditSummary(mapId, isReadable ? paramsFor({ sort: 'desc' }) : null);

  const problems = [...errors, ...feed.refused];

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-lg font-semibold text-foreground">Audit log</h1>
        <Link href={`/map/${mapId}`} className="text-muted-foreground hover:underline">
          {mapName}
        </Link>
        {isReadable && (
          <div className="ml-auto">
            <AuditZoneSwitch tz={view.tz} onChange={changeZone} />
          </div>
        )}
      </div>

      <AuditQueryBar
        mapId={mapId}
        query={query}
        errors={problems}
        rangeParams={paramsFor({ q: AUDIT_DEFAULT_QUERY, sort: 'desc' })}
        actorsHidden={feed.actorsHidden}
        onEditQuery={editQuery}
        onClear={() => updateView({ q: '' })}
      />
      <AuditFacets query={query} facets={summary.data?.facets ?? null} onEditQuery={editQuery} />
      {/* A range that cannot be read has its default in `view`, which must not pass for it. */}
      {isViewReadable && (
        <AuditTimeControls
          range={range}
          tz={view.tz}
          summary={summary.data}
          onChangeRange={(next) => updateView({ range: next })}
          onChangeZone={changeZone}
        />
      )}

      {problems.length === 0 ? (
        <AuditLog
          mapId={mapId}
          view={view}
          feedParams={feedParams}
          feed={feed}
          summary={summary}
          countsPilots={!query.filters.some((f) => f.key === 'actor')}
        />
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card/50 py-9 text-muted-foreground">
          <p>Events show here once the problem above is fixed.</p>
          {!isReadable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => updateView({ q: serializeAuditQuery(query) })}
            >
              Leave out what cannot be read
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function AuditLog({
  mapId,
  view,
  feedParams,
  feed,
  summary,
  countsPilots,
}: {
  mapId: string;
  view: AuditView;
  feedParams: string | null;
  feed: ReturnType<typeof useAuditFeed>;
  summary: ReturnType<typeof useAuditSummary>;
  /** The pilot count ignores `actor:` filters, so it is left out while one is set. */
  countsPilots: boolean;
}) {
  const { rows } = feed;
  const groups = useMemo(
    () => (view.group ? groupAuditBursts(rows) : rows.map((row) => [row])),
    [rows, view.group],
  );

  return (
    <>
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
            onShowAround={showAround}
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
