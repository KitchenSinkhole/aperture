'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowDownUp, ArrowUp } from 'lucide-react';
import { toast } from 'sonner';
import { AuditDetailPanel } from '@/components/audit/AuditDetailPanel';
import { AuditExportMenu } from '@/components/audit/AuditExportMenu';
import { MAX_LOADED_ROWS } from '@/components/audit/auditFeedState';
import { AuditFacets } from '@/components/audit/AuditFacets';
import { AuditQueryBar } from '@/components/audit/AuditQueryBar';
import { AuditZoneSwitch } from '@/components/audit/AuditRangePicker';
import { Kbd } from '@/components/audit/AuditRowMenu';
import {
  AuditTable,
  type AuditSelection,
  type EditAuditQuery,
} from '@/components/audit/AuditTable';
import { AuditTimeControls } from '@/components/audit/AuditTimeControls';
import { useAuditShortcuts } from '@/components/audit/useAuditShortcuts';
import { useAuditFeed, useAuditReading, useAuditSummary } from '@/components/audit/useAuditData';
import { Button } from '@/components/ui/button';
import { groupAuditBursts } from '@/lib/map/auditBursts';
import { count } from '@/lib/map/auditDescribe';
import {
  AUDIT_DEFAULT_QUERY,
  parseAuditQuery,
  parseAuditView,
  serializeAuditQuery,
  serializeAuditView,
} from '@/lib/map/auditQuery';
import { auditSpanAround } from '@/lib/map/auditTime';
import { cn } from '@/lib/utils';
import type { AuditLogRow, AuditRange, AuditView } from '@/types';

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

/** The address of the view in the URL, with a change made to it. */
function addressOf(change: Partial<AuditView>): string {
  const { view } = parseAuditView(new URLSearchParams(window.location.search));
  const search = serializeAuditView({ ...view, ...change }).toString();
  return `${window.location.pathname}${search && `?${search}`}`;
}

/** Change the view in the URL, which is the only place it is kept. */
function updateView(change: Partial<AuditView>, { replace = false } = {}) {
  const url = addressOf(change);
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

async function copyText(text: string, what: 'link' | 'row') {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(what === 'link' ? 'Link copied.' : 'Row copied.');
  } catch {
    toast.error(`Could not copy the ${what}.`);
  }
}

/** Copy a link that reopens the view, with a change made to it. */
const copyLink = (change: Partial<AuditView> = {}) =>
  copyText(`${window.location.origin}${addressOf(change)}`, 'link');

const copyEventLink = (event: string) => void copyLink({ event });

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
  const [wantsLive, setWantsLive] = useState(false);
  const reading = useAuditReading();
  const feed = useAuditFeed(mapId, reading, feedParams, wantsLive);
  const summary = useAuditSummary(
    mapId,
    reading,
    isReadable ? paramsFor({ sort: 'desc' }) : null,
    feed,
  );

  const problems = [...errors, ...feed.refused];
  const changeRange = (next: AuditRange) => {
    // The same preset counts back from a later now.
    if ('preset' in next && 'preset' in range && next.preset === range.preset) reading.reload();
    else updateView({ range: next });
  };

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-lg font-semibold text-foreground">Audit log</h1>
        <Link href={`/map/${mapId}`} className="text-muted-foreground hover:underline">
          {mapName}
        </Link>
        {isReadable && (
          <div className="ml-auto flex items-center gap-2">
            <AuditZoneSwitch tz={view.tz} onChange={changeZone} />
            <LiveToggle isOn={feed.isLive} isAvailable={feed.canFollow} onChange={setWantsLive} />
          </div>
        )}
      </div>

      <AuditQueryBar
        mapId={mapId}
        query={query}
        errors={problems}
        rangeParams={paramsFor({ q: AUDIT_DEFAULT_QUERY, sort: 'desc' })}
        actorsHidden={reading.actorsHidden}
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
          onChangeRange={changeRange}
          onChangeZone={changeZone}
        />
      )}

      {problems.length === 0 ? (
        <AuditLog
          mapId={mapId}
          view={view}
          feedParams={feedParams}
          exportParams={feed.window && paramsFor({ range: feed.window })}
          reading={reading}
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
  exportParams,
  reading,
  feed,
  summary,
  countsPilots,
}: {
  mapId: string;
  view: AuditView;
  feedParams: string | null;
  /** The view in the window the list shows, or null while that is unknown. */
  exportParams: string | null;
  reading: ReturnType<typeof useAuditReading>;
  feed: ReturnType<typeof useAuditFeed>;
  summary: ReturnType<typeof useAuditSummary>;
  /** The pilot count ignores `actor:` filters, so it is left out while one is set. */
  countsPilots: boolean;
}) {
  const { rows } = feed;
  const listKey = `${reading.id} ${feedParams}`;
  const openRow = rows.find((row) => row.id === view.event) ?? null;
  // Lives through changes of the view, so that the next list goes on from the same place.
  const [selection, setSelection] = useState<AuditSelection | null>(null);
  if (selection === null && openRow) {
    setSelection({ id: openRow.id, occurredAt: openRow.occurredAt, isBurst: false });
  }
  useAuditShortcuts((key) => {
    if (key !== 'escape' || view.event === null) return false;
    openEvent(null);
    return true;
  });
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
            ` · ${rows.length.toLocaleString('en-US')} loaded in ${count(groups.length, 'row')}`}
        </p>
        <p className="flex items-center gap-3 text-xs text-muted-foreground max-xl:hidden">
          <span>
            <Kbd>/</Kbd> search
          </span>
          <span>
            <Kbd>J</Kbd> <Kbd>K</Kbd> move
          </span>
          <span>
            <Kbd>Enter</Kbd> details
          </span>
          <span>
            <Kbd>Esc</Kbd> close
          </span>
        </p>
        <div className="ml-auto flex gap-2">
          <AuditExportMenu
            key={listKey}
            mapId={mapId}
            ask={reading.ask}
            params={exportParams}
            isNewestFirst={view.sort === 'desc'}
            isRangeRolling={feed.hasMovingStart}
            onCopyLink={() => void copyLink()}
          />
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
        {/* A new view starts at its first row, with every burst closed. */}
        <AuditList
          key={listKey}
          mapId={mapId}
          view={view}
          selection={selection}
          onSelect={setSelection}
          groups={groups}
          feed={feed}
          onStartOver={reading.reload}
        />
        {view.event !== null && (
          <AuditDetailPanel
            // What another reading showed must not stay: it can name a pilot who is hidden now.
            key={`${reading.id} ${view.event}`}
            mapId={mapId}
            ask={reading.ask}
            eventId={view.event}
            tz={view.tz}
            loadedRow={openRow}
            onEditQuery={editQuery}
            onShowAround={showAround}
            onCopyLink={copyEventLink}
            onClose={() => openEvent(null)}
          />
        )}
      </div>
    </>
  );
}

function AuditList({
  mapId,
  view,
  selection,
  onSelect,
  groups,
  feed,
  onStartOver,
}: {
  mapId: string;
  view: AuditView;
  selection: AuditSelection | null;
  onSelect: (selection: AuditSelection) => void;
  groups: AuditLogRow[][];
  feed: ReturnType<typeof useAuditFeed>;
  onStartOver: () => void;
}) {
  const { rows, isLive, waitingCount, catchUp, isAtNewest } = feed;
  const isNewestFirst = view.sort === 'desc';
  const markerRef = useRef<HTMLDivElement>(null);
  // Rows joining at the end of the list push the marker off the screen.
  const keepsMarker = useRef(false);

  useLayoutEffect(() => {
    if (!keepsMarker.current) return;
    keepsMarker.current = false;
    markerRef.current?.scrollIntoView({ block: 'nearest' });
  }, [rows]);
  useLayoutEffect(() => {
    if (!isAtNewest || waitingCount === 0) return;
    keepsMarker.current = !isNewestFirst;
    catchUp();
  }, [isAtNewest, waitingCount, isNewestFirst, catchUp]);

  const newestEnd = (isLive || waitingCount > 0) && (
    <>
      <NewestMarker
        ref={markerRef}
        // Below the screen, as on a small window, the top of the list is still ahead.
        rootMargin={isNewestFirst ? '0px 0px 100000px 0px' : '0px'}
        onSeen={feed.setIsNewestSeen}
      />
      {waitingCount > 0 && !isAtNewest && (
        <div
          role="status"
          className={cn(
            'sticky z-10 flex h-0 justify-center',
            isNewestFirst ? 'top-3 items-start' : 'bottom-3 items-end',
          )}
        >
          <Button
            size="sm"
            className="shadow-lg"
            onClick={() => {
              keepsMarker.current = true;
              catchUp();
            }}
          >
            {isNewestFirst ? <ArrowUp /> : <ArrowDown />}
            {count(waitingCount, 'new event', feed.hasMoreWaiting)}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <div className="min-w-0 flex-1">
      {isNewestFirst && newestEnd}
      {isLive && feed.liveError !== null && (
        <div role="alert" className="flex items-center justify-center gap-3 pb-3 text-destructive">
          New events could not be loaded: {feed.liveError}
          <Button variant="outline" size="sm" onClick={feed.retryLive}>
            Load new events
          </Button>
        </div>
      )}
      {feed.isCut && (
        <div className="flex items-center justify-center gap-3 pb-3 text-muted-foreground">
          The list no longer starts at the oldest event.
          <Button variant="outline" size="sm" onClick={onStartOver}>
            Start over
          </Button>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-border bg-card/50">
        <AuditTable
          mapId={mapId}
          groups={groups}
          isNewestFirst={isNewestFirst}
          tz={view.tz}
          openId={view.event}
          selection={selection}
          onSelect={onSelect}
          onOpen={openEvent}
          onEditQuery={editQuery}
          onShowAround={showAround}
          onCopyLink={copyEventLink}
          onCopyText={(text) => void copyText(text, 'row')}
          // Live holds the list until the marker shows, which is a little beyond the row.
          onReachNewest={() => markerRef.current?.scrollIntoView({ block: 'nearest' })}
        />
      </div>
      {/* Outside the scroll box above, which would cut off the observer's margin. */}
      {feed.loadMore && <LoadMoreMarker onReach={feed.loadMore} />}
      {!isNewestFirst && newestEnd}
      <ListEnd feed={feed} />
    </div>
  );
}

function LiveToggle({
  isOn,
  isAvailable,
  onChange,
}: {
  isOn: boolean;
  isAvailable: boolean;
  onChange: (isOn: boolean) => void;
}) {
  return (
    // A disabled button shows no title of its own.
    <span title={isAvailable ? undefined : 'Only a range that ends now or later can be followed.'}>
      <Button
        variant="outline"
        size="sm"
        aria-pressed={isOn}
        disabled={!isAvailable}
        onClick={() => onChange(!isOn)}
      >
        <span
          aria-hidden
          className={cn('size-[7px] rounded-full', isOn ? 'bg-emerald-400' : 'bg-muted-foreground')}
        />
        {isOn ? 'Live: following new events' : 'Live tail off'}
      </Button>
    </span>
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

/**
 * Stands where new events join the list, and reports whether that place is on the screen. It
 * is not until the browser has said so, and not once this is gone.
 */
function NewestMarker({
  ref,
  rootMargin,
  onSeen,
}: {
  ref: RefObject<HTMLDivElement | null>;
  rootMargin: string;
  onSeen: (isSeen: boolean) => void;
}) {
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => onSeen(entries.at(-1)!.isIntersecting), {
      rootMargin,
    });
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      onSeen(false);
    };
  }, [ref, rootMargin, onSeen]);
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
