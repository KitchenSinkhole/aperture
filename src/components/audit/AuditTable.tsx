'use client';

import { memo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Cog } from 'lucide-react';
import { ccpImageUrl } from '@/lib/integrations/links';
import { UNKNOWN_SIGNATURE, UNKNOWN_SYSTEM } from '@/lib/map/auditDescribe';
import { auditActorFilter, withAuditFilter, withAuditText } from '@/lib/map/auditQuery';
import { auditClock } from '@/lib/map/auditTime';
import { cn } from '@/lib/utils';
import type {
  AuditAction,
  AuditLogRow,
  AuditQuery,
  AuditSubjectType,
  AuditTarget,
  AuditView,
} from '@/types';

/** Applies a change to the query in the page's URL. */
export type EditAuditQuery = (edit: (query: AuditQuery) => AuditQuery) => void;

/** What stands between the targets of an event. */
export function targetSeparator(type: AuditSubjectType): string {
  if (type === 'connection') return '↔';
  return type === 'signature' ? 'in' : '·';
}

/** How each action is marked wherever it is named. */
export const ACTION_STYLE: Record<AuditAction, { glyph: string; text: string; badge: string }> = {
  added: { glyph: '+', text: 'text-emerald-400', badge: 'bg-emerald-400/15' },
  changed: { glyph: '~', text: 'text-amber-400', badge: 'bg-amber-400/15' },
  removed: { glyph: '−', text: 'text-red-400', badge: 'bg-red-400/15' },
};

interface RowHandlers {
  tz: AuditView['tz'];
  onSelect: (eventId: string) => void;
  onEditQuery: EditAuditQuery;
}

export interface AuditTableProps extends RowHandlers {
  /** One entry per row: a single event, or the events of a burst. */
  groups: AuditLogRow[][];
  selectedId: string | null;
}

export function AuditTable({ groups, selectedId, ...handlers }: AuditTableProps) {
  // Holds events rather than bursts: a burst grows as more of it loads, and stays open
  // as long as it contains one of these.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());

  const toggle = (burst: AuditLogRow[], isOpen: boolean) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (isOpen) for (const row of burst) next.delete(row.id);
      else next.add(burst[0]!.id);
      return next;
    });

  return (
    <table className="w-full min-w-[860px] table-fixed border-separate border-spacing-0 text-[13px]">
      <colgroup>
        <col className="w-[18%]" />
        <col className="w-[19%]" />
        <col className="w-[19%]" />
        <col className="w-[21%]" />
        <col className="w-[23%]" />
      </colgroup>
      <thead>
        <tr>
          {['Time', 'Actor', 'Action', 'Target', 'Change'].map((title) => (
            <th
              key={title}
              scope="col"
              className="border-b border-border bg-muted/50 px-2.5 py-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
            >
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => {
          const [first] = group as [AuditLogRow];
          if (group.length === 1) {
            return (
              <EventRow
                key={first.id}
                row={first}
                isSelected={first.id === selectedId}
                {...handlers}
              />
            );
          }
          const isOpen = group.some((row) => opened.has(row.id));
          return [
            <BurstRow
              key={`burst-${first.id}`}
              burst={group}
              isOpen={isOpen}
              // A closed burst stands in for the selected event it hides.
              isSelected={!isOpen && group.some((row) => row.id === selectedId)}
              onToggle={() => toggle(group, isOpen)}
              {...handlers}
            />,
            ...(isOpen
              ? group.map((row) => (
                  <EventRow
                    key={row.id}
                    row={row}
                    isInBurst
                    isSelected={row.id === selectedId}
                    {...handlers}
                  />
                ))
              : []),
          ];
        })}
      </tbody>
    </table>
  );
}

// Rows number in the thousands, and selecting one or loading a page changes few of them.
const EventRow = memo(function EventRow({
  row,
  isSelected,
  isInBurst = false,
  tz,
  onSelect,
  onEditQuery,
}: RowHandlers & { row: AuditLogRow; isSelected: boolean; isInBurst?: boolean }) {
  return (
    <TableRow isSelected={isSelected} onClick={() => onSelect(row.id)}>
      <Cell className={cn('flex-nowrap', isInBurst ? 'pl-7' : 'pl-2.5')}>
        <span className="w-4 shrink-0" />
        <TimeButton row={row} tz={tz} label={`Open details of event ${row.id}`} />
      </Cell>
      <Cell>
        <Actor row={row} onEditQuery={onEditQuery} />
      </Cell>
      <Cell>
        <Action action={row.action} verb={row.verb} noun={row.noun} />
      </Cell>
      <Cell>
        {row.targets.map((target, i) => (
          <span key={i} className="inline-flex max-w-full items-center gap-1.5">
            {i > 0 && (
              <span className="text-muted-foreground">{targetSeparator(row.subjectType)}</span>
            )}
            <Target target={target} onEditQuery={onEditQuery} />
          </span>
        ))}
      </Cell>
      <Cell className="gap-x-3">
        {row.changes.map((change, i) => (
          <span key={i} className="inline-flex max-w-full items-baseline gap-1.5">
            <span className="shrink-0 text-muted-foreground">{change.label}</span>
            {change.from !== null && (
              <>
                <span className="max-w-[20ch] truncate font-mono text-xs text-muted-foreground">
                  {change.from}
                </span>
                <span className="text-muted-foreground">→</span>
              </>
            )}
            <span className="max-w-[28ch] truncate font-mono text-xs font-medium text-foreground">
              {change.to}
            </span>
          </span>
        ))}
        {row.note && <span className="line-clamp-2 text-muted-foreground">{row.note}</span>}
      </Cell>
    </TableRow>
  );
});

function BurstRow({
  burst,
  isOpen,
  isSelected,
  onToggle,
  tz,
  onEditQuery,
}: RowHandlers & {
  burst: AuditLogRow[];
  isOpen: boolean;
  isSelected: boolean;
  onToggle: () => void;
}) {
  const first = burst[0]!;
  const subjects = new Set(burst.map((row) => row.subjectId)).size;
  const system = first.targets.find((target) => target.kind === 'system');
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const label = `${isOpen ? 'Collapse' : 'Expand'} ${burst.length} events`;
  return (
    <TableRow isSelected={isSelected} onClick={onToggle}>
      <Cell className="flex-nowrap">
        <Chevron aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <TimeButton row={first} tz={tz} label={label} isExpanded={isOpen} />
      </Cell>
      <Cell>
        <Actor row={first} onEditQuery={onEditQuery} />
      </Cell>
      <Cell>
        <Action
          action={first.action}
          verb={first.verb}
          // Several edits of one thing are not several things.
          noun={subjects > 1 ? `${subjects} ${first.noun}s` : first.noun}
        />
      </Cell>
      <Cell>{system && <Target target={system} onEditQuery={onEditQuery} />}</Cell>
      <Cell>
        <span className="text-muted-foreground">{burstFacts(burst, subjects)}</span>
      </Cell>
    </TableRow>
  );
}

function burstFacts(burst: AuditLogRow[], subjects: number): string {
  const first = burst[0]!;
  const last = burst.at(-1)!;
  const span = Math.abs(Date.parse(first.occurredAt) - Date.parse(last.occurredAt));
  return [
    subjects !== burst.length && `${burst.length} events`,
    first.kind === 'signature.create' && 'one paste',
    first.action === 'removed' && 'one sweep',
    span < 1000 ? `${span} ms` : `${(span / 1000).toFixed(1)} s`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function TableRow({
  isSelected,
  onClick,
  children,
}: {
  isSelected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <tr
      onClick={onClick}
      data-selected={isSelected || undefined}
      className="cursor-pointer hover:bg-muted/40 data-selected:bg-sky-400/15 [&:last-child>td]:border-b-0 [&>td]:border-b [&>td]:border-border/60"
    >
      {children}
    </tr>
  );
}

function Cell({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <td className="p-0 align-top">
      <div className={cn('flex min-w-0 flex-wrap items-center gap-1.5 px-2.5 py-2', className)}>
        {children}
      </div>
    </td>
  );
}

/** The row's action for the keyboard. A click reaches the row, which does the same. */
function TimeButton({
  row,
  tz,
  label,
  isExpanded,
}: {
  row: AuditLogRow;
  tz: AuditView['tz'];
  label: string;
  isExpanded?: boolean;
}) {
  const { date, time, ms } = auditClock(row.occurredAt, tz);
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={isExpanded}
      title={`${date} ${time}.${ms}`}
      className="font-mono text-xs whitespace-nowrap text-foreground"
    >
      <span className="text-muted-foreground">{date.slice(5)}</span> {time}
      <span className="text-muted-foreground">.{ms}</span>
    </button>
  );
}

function Actor({ row, onEditQuery }: { row: AuditLogRow; onEditQuery: EditAuditQuery }) {
  const { actor } = row;
  const filter = auditActorFilter(row);
  if (!filter) return <span className="text-muted-foreground">Hidden</span>;
  return (
    <>
      {actor ? (
        // eslint-disable-next-line @next/next/no-img-element -- static EVE CDN avatar
        <img
          src={ccpImageUrl('characters', BigInt(actor.mainId), 'portrait', 32)}
          alt=""
          loading="lazy"
          className="size-5 shrink-0 rounded-full bg-muted"
        />
      ) : (
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Cog aria-hidden className="size-3" />
        </span>
      )}
      <button
        type="button"
        title="Filter to this actor"
        onClick={(e) => {
          e.stopPropagation();
          onEditQuery((query) => withAuditFilter(query, filter));
        }}
        className={cn(
          'min-w-0 truncate text-left hover:underline',
          actor ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {actor ? actor.mainName : 'Automation'}
      </button>
      {actor && actor.actingId !== actor.mainId && (
        <span className="min-w-0 truncate text-[11px] text-muted-foreground">
          as {actor.actingName}
        </span>
      )}
    </>
  );
}

function Action({ action, verb, noun }: { action: AuditAction; verb: string; noun: string }) {
  const { glyph, text, badge } = ACTION_STYLE[action];
  return (
    <>
      <span
        aria-hidden
        className={cn(
          'flex size-[18px] shrink-0 items-center justify-center rounded font-mono text-xs font-medium',
          text,
          badge,
        )}
      >
        {glyph}
      </span>
      <span className={cn('font-medium', text)}>{verb}</span>
      {noun && <span>{noun}</span>}
    </>
  );
}

function Target({ target, onEditQuery }: { target: AuditTarget; onEditQuery: EditAuditQuery }) {
  const { kind, label } = target;
  const style = cn(
    'max-w-full truncate rounded border border-border bg-muted/50 px-1.5 text-xs leading-5 text-foreground',
    kind !== 'title' && 'font-mono',
  );
  if (!label.trim() || label === UNKNOWN_SYSTEM || label === UNKNOWN_SIGNATURE) {
    return <span className="text-muted-foreground">{label}</span>;
  }
  const isTitle = kind === 'title';
  return (
    <button
      type="button"
      title={isTitle ? `Search for ${label}` : `Filter to ${kind} ${label}`}
      onClick={(e) => {
        e.stopPropagation();
        onEditQuery((query) =>
          isTitle
            ? withAuditText(query, label)
            : withAuditFilter(query, {
                key: kind === 'signature' ? 'sig' : 'system',
                value: label,
                exclude: false,
              }),
        );
      }}
      className={cn(style, 'hover:border-muted-foreground')}
    >
      {label}
    </button>
  );
}
