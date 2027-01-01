'use client';

import { auditBucketSpan, auditClock } from '@/lib/map/auditTime';
import type { AuditRange, AuditSpan, AuditSummary, AuditView } from '@/types';

/** Height of the tallest bar, which leaves room above it in its button. */
const MAX_BAR_PX = 46;
/** A single event has to stay visible beside a burst of thousands. */
const MIN_BAR_PX = 2;

export interface AuditHistogramProps {
  /** The counts of the view, or null while there are none. */
  summary: (AuditSummary & { now: string }) | null;
  /** The range the counts are for. */
  range: AuditRange;
  tz: AuditView['tz'];
  /** A bar was clicked. The span holds exactly the events it counts. */
  onZoom: (span: AuditSpan) => void;
}

export function AuditHistogram({ summary, range, tz, onZoom }: AuditHistogramProps) {
  const buckets = summary?.buckets ?? [];
  const max = Math.max(1, ...buckets.map(({ count }) => count));
  const height = (count: number) =>
    count === 0 ? 0 : Math.max(MIN_BAR_PX, Math.round((count / max) * MAX_BAR_PX));
  const shownAt = (iso: string) => {
    const { date, time } = auditClock(iso, tz);
    return `${date.slice(5)} ${time}`;
  };
  const end = summary && ('preset' in range ? summary.now : range.to);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div
        role="group"
        aria-label="Events over time"
        className="flex h-[54px] items-end gap-0.5 border-b border-border"
      >
        {summary &&
          buckets.map(({ start, count, removed }) => {
            const span = auditBucketSpan(summary, start, range);
            const label = `${shownAt(span.from)} to ${shownAt(span.to)}: ${count.toLocaleString('en-US')} ${count === 1 ? 'event' : 'events'}, ${removed.toLocaleString('en-US')} ${removed === 1 ? 'removal' : 'removals'}`;
            return (
              <button
                key={start}
                type="button"
                aria-label={label}
                title={label}
                disabled={count === 0}
                onClick={() => onZoom(span)}
                className="flex h-full min-w-0 flex-1 flex-col justify-end gap-px rounded-t-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:hover:bg-transparent"
              >
                <span className="rounded-[1px] bg-red-400" style={{ height: height(removed) }} />
                <span
                  className="rounded-[1px] bg-slate-400"
                  style={{ height: Math.max(0, height(count) - height(removed)) }}
                />
              </button>
            );
          })}
      </div>
      <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
        <span className="font-mono">{buckets[0] && shownAt(buckets[0].start)}</span>
        <span className="flex flex-wrap items-center justify-center gap-x-3">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[1px] bg-slate-400" />
            events
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[1px] bg-red-400" />
            removals
          </span>
          <span>click a bar to zoom</span>
        </span>
        <span className="font-mono">{end && shownAt(end)}</span>
      </div>
    </div>
  );
}
