'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ACTION_STYLE, targetSeparator } from '@/components/audit/AuditTable';
import { AuditTargetLabel, systemTextStyle } from '@/components/audit/AuditTargetLabel';
import { formatWormholeMass } from '@/lib/eve/wormholeFormat';
import { count, duration } from '@/lib/map/auditDescribe';
import { auditActorName } from '@/lib/map/auditQuery';
import { auditClock } from '@/lib/map/auditTime';
import {
  auditEventHref,
  auditTimeline,
  type AuditJumpRun,
  type AuditTimelineItem,
} from '@/lib/map/auditTraceView';
import { cn } from '@/lib/utils';
import type { AuditTraceEvent, AuditTraceType, AuditView } from '@/types';

export interface AuditTraceTimelineProps {
  mapId: string;
  subjectType: AuditTraceType;
  /** Oldest first. */
  events: AuditTraceEvent[];
  /** The jumps to show among the events. */
  runs: AuditJumpRun[];
  /** The present, when the life goes on. */
  until: string | null;
  /** Older nearby events were left out. */
  isNearbyCapped: boolean;
  /** Before this instant events can be missing; null when none are. */
  completeFrom: string | null;
  tz: AuditView['tz'];
}

export function AuditTraceTimeline({
  mapId,
  subjectType,
  events,
  runs,
  until,
  isNearbyCapped,
  completeFrom,
  tz,
}: AuditTraceTimelineProps) {
  const nearby = events.filter(({ relation }) => relation === 'nearby').length;
  return (
    <section
      aria-label="Timeline"
      className="min-w-0 flex-[999_1_620px] rounded-lg border border-border bg-card/50 px-4.5 pt-2 pb-3"
    >
      {isNearbyCapped && (
        <p className="py-2 text-amber-400">
          {subjectType === 'system' ? 'This system has' : 'The end systems have'} more events than
          fit here. Only the newest {nearby.toLocaleString('en-US')} of those tagged “
          {nearbyTag(subjectType)}” are shown, and older ones are left out.
        </p>
      )}
      {events.length === 0 && runs.length === 0 && (
        <p className="py-4 text-center text-muted-foreground">No event of it is in the log.</p>
      )}
      <ol>
        {auditTimeline(events, runs, tz, until, completeFrom).map((item, i) => (
          <li key={itemKey(item, i)}>
            <Item item={item} mapId={mapId} subjectType={subjectType} tz={tz} />
          </li>
        ))}
      </ol>
    </section>
  );
}

const nearbyTag = (subjectType: AuditTraceType): string =>
  subjectType === 'system' ? 'in this system' : 'in an end system';

const itemKey = (item: AuditTimelineItem, index: number): string => {
  switch (item.kind) {
    case 'event':
      return item.event.id;
    case 'jumps':
      return `jumps ${item.run.from}`;
    default:
      return `${item.kind} ${index}`;
  }
};

function Item({
  item,
  mapId,
  subjectType,
  tz,
}: {
  item: AuditTimelineItem;
  mapId: string;
  subjectType: AuditTraceType;
  tz: AuditView['tz'];
}) {
  switch (item.kind) {
    case 'day':
      return (
        <h2 className="mt-2.5 mb-0.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          {new Date(`${item.date}T00:00:00Z`).toLocaleDateString('en-US', {
            timeZone: 'UTC',
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })}
        </h2>
      );
    case 'quiet':
      return (
        <p className="my-0.5 ml-[124px] border-l border-dashed border-border py-1.5 pl-5.5 text-xs text-muted-foreground">
          {duration(item.ms)} with no changes{item.isOpen && ' since'}
        </p>
      );
    case 'jumps':
      return <JumpRun run={item.run} tz={tz} />;
    case 'event':
      return <Event event={item.event} mapId={mapId} subjectType={subjectType} tz={tz} />;
    default:
      return item satisfies never;
  }
}

function Entry({
  time,
  glyph,
  badge,
  children,
}: {
  time: ReactNode;
  glyph: string;
  badge: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[104px_22px_minmax(0,1fr)] items-start gap-x-3 border-t border-border/50 py-2">
      <span className="font-mono text-xs leading-5">{time}</span>
      <span
        aria-hidden
        className={cn(
          'flex size-[18px] items-center justify-center rounded font-mono text-xs font-medium',
          badge,
        )}
      >
        {glyph}
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{children}</div>
    </div>
  );
}

function Event({
  event,
  mapId,
  subjectType,
  tz,
}: {
  event: AuditTraceEvent;
  mapId: string;
  subjectType: AuditTraceType;
  tz: AuditView['tz'];
}) {
  const { date, time, ms } = auditClock(event.occurredAt, tz);
  const { glyph, text, badge } = ACTION_STYLE[event.action];
  // The page's title already says what the subject's own changes are of.
  const isPlainChange =
    event.relation === 'own' && event.action === 'changed' && event.changes.length > 0;
  return (
    <Entry
      time={
        <Link
          href={auditEventHref(mapId, event, tz)}
          title={`${date} ${time}.${ms}: open event #${event.id} in the log`}
          className="text-foreground hover:underline"
        >
          {time}
          <span className="text-muted-foreground">.{ms}</span>
        </Link>
      }
      glyph={glyph}
      badge={cn(text, badge)}
    >
      <Actor event={event} />
      {!isPlainChange && (
        <>
          <span className={cn('font-medium', text)}>
            {event.verb} {event.noun}
          </span>
          {event.targets.map((target, i) => (
            <span key={i} className="inline-flex max-w-full items-center gap-2">
              {i > 0 && (
                <span className="text-muted-foreground">{targetSeparator(event.subjectType)}</span>
              )}
              <span
                className={cn(
                  'truncate rounded border border-border bg-muted/50 px-1.5 text-xs leading-5 text-foreground',
                  target.kind !== 'title' && 'font-mono',
                )}
              >
                <AuditTargetLabel target={target} />
              </span>
            </span>
          ))}
        </>
      )}
      {event.changes.map(({ label, from, to, fromSecurity, toSecurity }, i) => (
        <span key={i} className="inline-flex max-w-full items-baseline gap-1.5">
          <span className="shrink-0 text-muted-foreground">{label}</span>
          {from !== null && (
            <>
              <span
                className="max-w-[40ch] truncate font-mono text-xs text-muted-foreground"
                style={systemTextStyle(fromSecurity)}
              >
                {from}
              </span>
              <span className="text-muted-foreground">→</span>
            </>
          )}
          <span
            className="max-w-[60ch] truncate font-mono text-xs text-foreground"
            style={systemTextStyle(toSecurity)}
          >
            {to}
          </span>
        </span>
      ))}
      {event.note && <span className="line-clamp-2 text-muted-foreground">{event.note}</span>}
      {event.relation === 'signature' && <Tag>linked signature</Tag>}
      {event.relation === 'nearby' && <Tag>{nearbyTag(subjectType)}</Tag>}
    </Entry>
  );
}

function Actor({ event }: { event: AuditTraceEvent }) {
  const { actor } = event;
  if (!actor) return <span className="text-muted-foreground">{auditActorName(event)}</span>;
  return (
    <span className="text-foreground">
      {actor.mainName}
      {actor.actingId !== actor.mainId && (
        <span className="text-[11px] text-muted-foreground"> as {actor.actingName}</span>
      )}
    </span>
  );
}

function JumpRun({ run, tz }: { run: AuditJumpRun; tz: AuditView['tz'] }) {
  const from = auditClock(run.from, tz);
  const to = auditClock(run.to, tz);
  return (
    <Entry
      time={
        <>
          <span className="text-foreground">{from.time}</span>
          {run.to !== run.from && (
            <span className="block text-muted-foreground">
              to {to.date !== from.date && `${to.date.slice(5)} `}
              {to.time}
            </span>
          )}
        </>
      }
      glyph="»"
      badge="bg-slate-400/15 text-slate-300"
    >
      <span className="text-foreground">{jumpRunText(run)}</span>
      <span className="text-muted-foreground">{jumpers(run)}</span>
      <Tag>mass log</Tag>
    </Entry>
  );
}

/** `12 jumps, 1,420 kt`, as a minimum where jumps of the run can be missing. */
export function jumpRunText({ jumps, massKg, isPartial }: AuditJumpRun): string {
  return `${count(jumps.length, 'jump', isPartial)}, ${isPartial ? 'at least ' : ''}${formatWormholeMass(massKg)}`;
}

/** `Sable Rourke ×3, Ket Amaro ×9 in Megathron`: each pilot, and the ship if it was one. */
function jumpers({ jumps }: AuditJumpRun): string {
  const byPilot = Map.groupBy(jumps, ({ pilot }) => pilot?.mainId ?? null);
  return [...byPilot.values()]
    .toSorted((a, b) => b.length - a.length)
    .map((own) => {
      const name = own[0]!.pilot?.mainName ?? 'unknown pilot';
      const ships = new Set(own.map(({ shipName }) => shipName));
      const [ship] = ships;
      return [name, own.length > 1 && `×${own.length}`, ships.size === 1 && ship && `in ${ship}`]
        .filter(Boolean)
        .join(' ');
    })
    .join(', ');
}

function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-border px-1.5 text-[11px] whitespace-nowrap text-muted-foreground">
      {children}
    </span>
  );
}
