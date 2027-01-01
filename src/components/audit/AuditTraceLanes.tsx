'use client';

import type { ReactNode } from 'react';
import { ACTION_STYLE, targetSeparator } from '@/components/audit/AuditTable';
import { jumpRunText } from '@/components/audit/AuditTraceTimeline';
import { AUDIT_EOL_LABELS, auditTargetText, duration } from '@/lib/map/auditDescribe';
import { auditClock } from '@/lib/map/auditTime';
import type { AuditJumpRun } from '@/lib/map/auditTraceView';
import { cn } from '@/lib/utils';
import type {
  AuditTraceConnection,
  AuditTraceEol,
  AuditTraceEvent,
  AuditTraceSegment,
  AuditView,
} from '@/types';

type Lanes = AuditTraceConnection['lanes'];
type Mass = NonNullable<Lanes['mass'][number]['value']>;

const QUIET_SEGMENT = 'bg-muted text-muted-foreground';
const UNKNOWN_SEGMENT = 'border border-dashed border-border text-muted-foreground';

const MASS_SEGMENT: Record<Mass, string> = {
  fresh: 'bg-emerald-900 text-emerald-100',
  reduced: 'bg-amber-800 text-amber-100',
  critical: 'bg-red-700 text-red-50',
};

const EOL_SEGMENT: Record<AuditTraceEol['stage'], string> = {
  none: QUIET_SEGMENT,
  eol: 'bg-purple-900 text-purple-100',
  critical: 'bg-fuchsia-800 text-fuchsia-50',
  expired: 'bg-red-800 text-red-50',
};

/** Where the time labels stand, in percent of the life. */
const TICKS = [0, 25, 50, 75, 100];
const DAY_MS = 24 * 60 * 60_000;

/** An EOL state in words. */
export function eolText({ stage, isEstimated }: AuditTraceEol): string {
  return `${AUDIT_EOL_LABELS[stage]}${isEstimated ? ', estimated' : ''}`;
}

/** Why no jumps are shown, or null when there are some. */
export function jumpsMissing(connection: AuditTraceConnection): string | null {
  if (connection.jumpsHidden) return 'hidden during Blackout';
  if (!connection.jumps) return 'not recorded';
  return connection.jumps.length === 0 ? 'none logged' : null;
}

export interface AuditTraceLanesProps {
  connection: AuditTraceConnection;
  /** The connection's jumps, gathered. */
  runs: AuditJumpRun[];
  events: AuditTraceEvent[];
  tz: AuditView['tz'];
}

export function AuditTraceLanes({ connection, runs, events, tz }: AuditTraceLanesProps) {
  const { mass, eol, rolling } = connection.lanes;
  const first = mass[0];
  const last = mass.at(-1);
  // A life that ended as it began has no time to draw.
  if (!first || !last) return null;

  const start = Date.parse(first.from);
  const length = Date.parse(last.to) - start;
  const isWithin = (iso: string) => iso >= first.from && iso <= last.to;
  const at = (iso: string) =>
    Math.min(100, Math.max(0, ((Date.parse(iso) - start) / length) * 100));
  const clock = (iso: string) => {
    const { date, time } = auditClock(iso, tz);
    return `${date.slice(5)} ${time}`;
  };
  const tick = (percent: number) => {
    const iso = new Date(start + (length * percent) / 100).toISOString();
    const { date, time } = auditClock(iso, tz);
    return length < DAY_MS ? time.slice(0, 5) : `${date.slice(5)} ${time.slice(0, 5)}`;
  };
  const segments = <V,>(
    lane: AuditTraceSegment<V>[],
    show: (value: V) => { text: string; className: string },
  ) =>
    lane.map(({ value, from, to }) => {
      const { text, className } =
        value === null ? { text: 'unknown', className: UNKNOWN_SEGMENT } : show(value);
      return (
        <span
          key={from}
          title={`${text}, ${clock(from)} to ${clock(to)} (${duration(Date.parse(to) - Date.parse(from))})`}
          className={cn(
            'absolute inset-y-0 flex min-w-[3px] items-center overflow-hidden rounded-sm text-[11px] font-medium',
            className,
          )}
          style={{ left: `${at(from)}%`, width: `calc(${at(to) - at(from)}% - 1px)` }}
        >
          <span className="truncate px-2">{text}</span>
        </span>
      );
    });
  const missing = jumpsMissing(connection);

  return (
    <section
      aria-label="State over its life"
      className="overflow-x-auto rounded-lg border border-border bg-card px-4 pt-3.5 pb-3"
    >
      <div className="flex min-w-[720px] flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
          <h2 className="font-semibold text-foreground">State over its life</h2>
          <span className="text-xs text-muted-foreground">
            Each lane shows what was recorded of the connection at that moment.
          </span>
        </div>
        <Lane label="Mass">
          {segments(mass, (value) => ({ text: value, className: MASS_SEGMENT[value] }))}
        </Lane>
        <Lane label="EOL">
          {segments(eol, (value) => ({
            text: eolText(value),
            className: EOL_SEGMENT[value.stage],
          }))}
        </Lane>
        <Lane label="Rolling">
          {segments(rolling, (value) => ({
            text: value ? 'on' : 'off',
            className: value ? 'bg-orange-700 text-orange-50' : QUIET_SEGMENT,
          }))}
        </Lane>
        <Lane label="Jumps" className="rounded bg-background">
          {missing ? (
            <span className="flex h-full items-center px-2 text-[11px] text-muted-foreground">
              {missing}
            </span>
          ) : (
            runs.map((run) => (
              <span
                key={run.from}
                data-marker="jumps"
                title={`${clock(run.from)}: ${jumpRunText(run)}`}
                className="absolute inset-y-[3px] min-w-[6px] rounded-sm bg-slate-400"
                style={{
                  left: `min(${at(run.from)}%, 100% - 6px)`,
                  width: `${at(run.to) - at(run.from)}%`,
                }}
              />
            ))
          )}
        </Lane>
        <Lane label="Changes">
          {events
            // A linked signature can have been scanned before the connection was drawn.
            .filter((event) => event.relation !== 'nearby' && isWithin(event.occurredAt))
            .map((event) => {
              const names = event.targets
                .map(auditTargetText)
                .join(` ${targetSeparator(event.subjectType)} `);
              return (
                <span
                  key={event.id}
                  data-marker="change"
                  title={`${clock(event.occurredAt)}: ${event.verb} ${event.noun} ${names}`}
                  className={cn(
                    'absolute top-[7px] size-2 rounded-full bg-current',
                    ACTION_STYLE[event.action].text,
                  )}
                  style={{ left: `calc((100% - 8px) * ${at(event.occurredAt) / 100})` }}
                />
              );
            })}
        </Lane>
        <Lane label="">
          <span className="absolute inset-x-0 top-0 flex justify-between border-t border-border pt-1 font-mono text-[11px] text-muted-foreground">
            {TICKS.map((percent) => (
              <span
                key={percent}
                className="flex w-0 justify-center first:justify-start last:justify-end"
              >
                <span className="whitespace-nowrap">{tick(percent)}</span>
              </span>
            ))}
          </span>
        </Lane>
        <div className="flex flex-wrap gap-x-4 gap-y-1 pl-[76px] text-[11px] text-muted-foreground">
          {(['added', 'changed', 'removed'] as const).map((action) => (
            <span key={action} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className={cn('size-2 rounded-full bg-current', ACTION_STYLE[action].text)}
              />
              {action}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function Lane({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className={cn('relative h-[22px]', className)}>{children}</div>
    </div>
  );
}
