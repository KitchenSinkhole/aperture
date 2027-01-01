'use client';

import { useSyncExternalStore } from 'react';
import { AuditHistogram } from '@/components/audit/AuditHistogram';
import { AuditRangePicker } from '@/components/audit/AuditRangePicker';
import { Button } from '@/components/ui/button';
import { AUDIT_RANGE_PRESETS } from '@/lib/map/auditQuery';
import { auditClock } from '@/lib/map/auditTime';
import type { AuditRange, AuditSpan, AuditSummary, AuditView } from '@/types';

const subscribeToNothing = () => () => {};

export interface AuditTimeControlsProps {
  range: AuditRange;
  tz: AuditView['tz'];
  /** The counts of the view, or null while there are none. */
  summary: (AuditSummary & { now: string }) | null;
  onChangeRange: (range: AuditRange) => void;
  onChangeZone: (tz: AuditView['tz']) => void;
}

export function AuditTimeControls({
  range,
  tz,
  summary,
  onChangeRange,
  onChangeZone,
}: AuditTimeControlsProps) {
  const isPreset = 'preset' in range;
  const zoomedFrom = isPreset ? undefined : range.zoomedFrom;
  const span = shownSpan(range, summary);
  // The server does not know the browser's zone, so it leaves the times out.
  const isInBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );

  // Zooming further in still resets to where the first zoom started.
  const zoomTo = (bar: AuditSpan) => onChangeRange({ ...bar, zoomedFrom: zoomedFrom ?? range });

  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3 rounded-lg border border-border bg-card/50 px-3.5 py-3">
      <div className="flex min-w-0 flex-[0_1_460px] flex-col gap-2">
        <div role="group" aria-label="Time range" className="flex flex-wrap items-center gap-1">
          <span aria-hidden className="mr-1 text-xs text-muted-foreground">
            Last
          </span>
          {AUDIT_RANGE_PRESETS.map((preset) => {
            const isOn = isPreset && range.preset === preset;
            return (
              <Button
                key={preset}
                variant={isOn ? 'default' : 'outline'}
                size="xs"
                aria-pressed={isOn}
                className="font-mono"
                onClick={() => onChangeRange({ preset })}
              >
                {preset === 'all' ? 'All' : preset}
              </Button>
            );
          })}
          <AuditRangePicker
            tz={tz}
            span={span}
            isOn={!isPreset && !zoomedFrom}
            onChangeZone={onChangeZone}
            onPick={onChangeRange}
          />
          {zoomedFrom && (
            <Button variant="secondary" size="xs" onClick={() => onChangeRange(zoomedFrom)}>
              Reset zoom
            </Button>
          )}
        </div>
        <p className="font-mono text-xs text-foreground">
          {!isInBrowser ? (
            '…'
          ) : span ? (
            <>
              {clockText(span.from, tz)} <span className="text-muted-foreground">to</span>{' '}
              {clockText(span.to, tz)}
            </>
          ) : (
            'Up to now'
          )}{' '}
          <span className="text-muted-foreground">{tz === 'eve' ? 'EVE' : 'local'}</span>
        </p>
      </div>
      <div className="min-w-0 flex-[999_1_460px]">
        <AuditHistogram summary={summary} range={range} tz={tz} onZoom={zoomTo} />
      </div>
    </div>
  );
}

/** The ends of the range. Those of a preset are known only once its events are counted. */
function shownSpan(
  range: AuditRange,
  summary: AuditTimeControlsProps['summary'],
): AuditSpan | null {
  if (!('preset' in range)) return range;
  return summary && { from: summary.buckets[0]!.start, to: summary.now };
}

function clockText(iso: string, tz: AuditView['tz']): string {
  const { date, time } = auditClock(iso, tz);
  return `${date} ${time}`;
}
