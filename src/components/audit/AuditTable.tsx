'use client';

import { memo, useCallback, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Cog, Ellipsis } from 'lucide-react';
import { isNewer } from '@/components/audit/auditFeedState';
import {
  AuditRowMenu,
  auditRowPivots,
  type AuditRowActions,
} from '@/components/audit/AuditRowMenu';
import { AuditTargetLabel, systemTextStyle } from '@/components/audit/AuditTargetLabel';
import { useAuditShortcuts } from '@/components/audit/useAuditShortcuts';
import { ccpImageUrl } from '@/lib/integrations/links';
import { auditTargetText, UNKNOWN_SIGNATURE, UNKNOWN_SYSTEM } from '@/lib/map/auditDescribe';
import {
  auditActorFilter,
  auditActorName,
  withAuditFilter,
  withAuditText,
} from '@/lib/map/auditQuery';
import { auditClock, localUtcOffset } from '@/lib/map/auditTime';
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

/** The row that the keyboard acts on. */
export interface AuditSelection {
  /** Its event, or one of its events if it is a burst. */
  id: string;
  /** With `id` the place in the log, which stays known when the row is gone. */
  occurredAt: string;
  isBurst: boolean;
}

interface RowHandlers {
  tz: AuditView['tz'];
  onSelect: (selection: AuditSelection) => void;
  /** Open the details of an event. */
  onOpen: (eventId: string) => void;
  onEditQuery: EditAuditQuery;
}

export interface AuditTableProps
  extends Omit<RowHandlers, 'tz'>, Omit<AuditRowActions, 'onNavigate' | 'onCopyRow'> {
  /** One entry per row: a single event, or the events of a burst. */
  groups: AuditLogRow[][];
  isNewestFirst: boolean;
  /** The event whose details are open. */
  openId: string | null;
  selection: AuditSelection | null;
  onCopyText: (text: string) => void;
  /** The keyboard moved to the newest row. */
  onReachNewest: () => void;
}

/** One `<tr>` of the body. */
interface Line {
  kind: 'event' | 'burst' | 'member';
  rows: AuditLogRow[];
}

/** Ask for the menu of a row, at a place on the screen. */
type OpenMenu = (rows: AuditLogRow[], at: DOMRect) => void;

export function AuditTable({
  groups,
  isNewestFirst,
  openId,
  selection,
  mapId,
  view,
  onSelect,
  onOpen,
  onEditQuery,
  onShowAround,
  onCopyLink,
  onCopyText,
  onReachNewest,
}: AuditTableProps) {
  const { tz } = view;
  const router = useRouter();
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  // Holds events rather than bursts: a burst grows as more of it loads, and stays open
  // as long as it contains one of these.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  // Kept once closed, so that the menu can fade out.
  const [menu, setMenu] = useState<{ rows: AuditLogRow[]; at: DOMRect; isOpen: boolean } | null>(
    null,
  );

  const isOpenBurst = (burst: AuditLogRow[]) => burst.some((row) => opened.has(row.id));
  const lines = groups.flatMap((group): Line[] => {
    if (group.length === 1) return [{ kind: 'event', rows: group }];
    const members = isOpenBurst(group)
      ? group.map((row): Line => ({ kind: 'member', rows: [row] }))
      : [];
    return [{ kind: 'burst', rows: group }, ...members];
  });
  const selected = selection ? findLine(lines, selection) : -1;

  const toggle = (burst: AuditLogRow[]) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (burst.some((row) => prev.has(row.id))) for (const row of burst) next.delete(row.id);
      else next.add(burst[0]!.id);
      return next;
    });
  const openMenu: OpenMenu = useCallback(
    (rows, at) => {
      onSelect(selectionOf(rows));
      setMenu({ rows, at, isOpen: true });
    },
    [onSelect],
  );

  /** So that Enter presses this row, and not what was clicked before. */
  const focusRow = (line: number) =>
    bodyRef.current!.rows[line]?.querySelector('button')!.focus({ preventScroll: true });
  const closeMenu = () => {
    setMenu((prev) => prev && { ...prev, isOpen: false });
    focusRow(selected);
  };

  const move = (step: 1 | -1) => {
    if (lines.length === 0) return;
    let to = 0;
    if (selected >= 0) to = selected + step;
    else if (selection) {
      // The row is gone, so its neighbours are found by where it was.
      const next = lines.findIndex(({ rows: [row] }) =>
        isNewestFirst ? isNewer(selection, row!) : isNewer(row!, selection),
      );
      const after = next < 0 ? lines.length : next;
      to = step > 0 ? after : after - 1;
    }
    to = Math.min(Math.max(to, 0), lines.length - 1);
    onSelect(selectionOf(lines[to]!.rows));
    bodyRef.current!.rows[to]!.scrollIntoView({ block: 'nearest' });
    if (to === (isNewestFirst ? 0 : lines.length - 1)) onReachNewest();
    focusRow(to);
  };

  const pivotsOf = (rows: AuditLogRow[]) =>
    auditRowPivots(rows, {
      mapId,
      view,
      onNavigate: (href) => router.push(href),
      onEditQuery,
      onShowAround,
      onCopyLink,
      onCopyRow: (copied) => onCopyText(auditRowText(copied, tz)),
    });

  useAuditShortcuts((key) => {
    if (key === 'j' || key === 'k') {
      move(key === 'j' ? 1 : -1);
      return true;
    }
    const line = lines[selected];
    if (!line) return false;
    if (key === 'enter') {
      if (line.kind === 'burst') toggle(line.rows);
      else onOpen(line.rows[0]!.id);
      return true;
    }
    const pivot = pivotsOf(line.rows)
      .flat()
      .find(({ shortcut }) => shortcut === key);
    pivot?.run();
    return pivot !== undefined;
  });

  return (
    <>
      <table className="w-full min-w-[860px] table-fixed border-separate border-spacing-0 text-[13px]">
        <colgroup>
          <col className="w-[18%]" />
          <col className="w-[19%]" />
          <col className="w-[19%]" />
          <col className="w-[21%]" />
          <col />
          <col className="w-9" />
        </colgroup>
        <thead>
          <tr>
            {['Time', 'Actor', 'Action', 'Target', 'Change', 'Menu'].map((title) => (
              <th
                key={title}
                scope="col"
                className="border-b border-border bg-muted/50 px-2.5 py-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
              >
                {title === 'Menu' ? <span className="sr-only">{title}</span> : title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {lines.map(({ kind, rows }, i) => {
            const first = rows[0]!;
            if (kind === 'burst') {
              const isExpanded = isOpenBurst(rows);
              return (
                <BurstRow
                  key={`burst-${first.id}`}
                  burst={rows}
                  isExpanded={isExpanded}
                  // A closed burst stands in for the open event it hides.
                  isOpen={!isExpanded && rows.some((row) => row.id === openId)}
                  isSelected={i === selected}
                  tz={tz}
                  onToggle={() => {
                    onSelect(selectionOf(rows));
                    toggle(rows);
                  }}
                  onEditQuery={onEditQuery}
                  onOpenMenu={openMenu}
                />
              );
            }
            return (
              <EventRow
                key={first.id}
                row={first}
                isInBurst={kind === 'member'}
                isOpen={first.id === openId}
                isSelected={i === selected}
                tz={tz}
                onSelect={onSelect}
                onOpen={onOpen}
                onEditQuery={onEditQuery}
                onOpenMenu={openMenu}
              />
            );
          })}
        </tbody>
      </table>
      {menu && (
        <AuditRowMenu
          isOpen={menu.isOpen}
          pivots={pivotsOf(menu.rows)}
          at={menu.at}
          onClose={closeMenu}
        />
      )}
    </>
  );
}

const selectionOf = (rows: AuditLogRow[]): AuditSelection => ({
  id: rows[0]!.id,
  occurredAt: rows[0]!.occurredAt,
  isBurst: rows.length > 1,
});

/** The selected row's line, or that of the burst it is hidden in. -1 when it is not listed. */
function findLine(lines: Line[], { id, isBurst }: AuditSelection): number {
  const holds = ({ rows }: Line) => rows.some((row) => row.id === id);
  const exact = lines.findIndex((line) => (line.kind === 'burst') === isBurst && holds(line));
  return exact < 0 ? lines.findIndex(holds) : exact;
}

/** An event in words: what was done to what. */
function eventTitle({ verb, noun, subjectType, targets }: AuditLogRow): string {
  const named = targets
    .map((target) => (target.kind === 'title' ? `“${target.label}”` : auditTargetText(target)))
    .join(` ${targetSeparator(subjectType)} `);
  return [verb, noun, named].filter(Boolean).join(' ');
}

/** What a row of the table says, as one line of text. */
function auditRowText(rows: AuditLogRow[], tz: AuditView['tz']): string {
  const first = rows[0]!;
  const { date, time, ms } = auditClock(first.occurredAt, tz);
  const zone = tz === 'eve' ? 'EVE' : localUtcOffset(first.occurredAt);
  const { actor } = first;
  let who = auditActorName(first);
  if (actor && actor.actingId !== actor.mainId) who += ` as ${actor.actingName}`;
  const changes = first.changes.map(({ label, from, to }) =>
    from === null ? `${label} ${to}` : `${label} ${from} → ${to}`,
  );
  const system = burstSystem(rows);
  const what =
    rows.length === 1
      ? [eventTitle(first), changes.join(', '), first.note]
      : [`${first.verb} ${burstNoun(rows)}`, system && auditTargetText(system), burstFacts(rows)];
  return [`${date} ${time}.${ms} ${zone}`, who, ...what]
    .filter(Boolean)
    .join(' · ')
    .replace(/\s+/g, ' ');
}

// Rows number in the thousands, and selecting one or loading a page changes few of them.
const EventRow = memo(function EventRow({
  row,
  isInBurst,
  isOpen,
  isSelected,
  tz,
  onSelect,
  onOpen,
  onEditQuery,
  onOpenMenu,
}: RowHandlers & {
  row: AuditLogRow;
  isInBurst: boolean;
  isOpen: boolean;
  isSelected: boolean;
  onOpenMenu: OpenMenu;
}) {
  return (
    <TableRow
      isOpen={isOpen}
      isSelected={isSelected}
      menuLabel={`Actions for event ${row.id}`}
      onClick={() => {
        onSelect(selectionOf([row]));
        onOpen(row.id);
      }}
      onOpenMenu={(at) => onOpenMenu([row], at)}
    >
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
                <span
                  className="max-w-[20ch] truncate font-mono text-xs text-muted-foreground"
                  style={systemTextStyle(change.fromSecurity)}
                >
                  {change.from}
                </span>
                <span className="text-muted-foreground">→</span>
              </>
            )}
            <span
              className="max-w-[28ch] truncate font-mono text-xs font-medium text-foreground"
              style={systemTextStyle(change.toSecurity)}
            >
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
  isExpanded,
  isOpen,
  isSelected,
  onToggle,
  tz,
  onEditQuery,
  onOpenMenu,
}: Pick<RowHandlers, 'tz' | 'onEditQuery'> & {
  burst: AuditLogRow[];
  isExpanded: boolean;
  isOpen: boolean;
  isSelected: boolean;
  onToggle: () => void;
  onOpenMenu: OpenMenu;
}) {
  const first = burst[0]!;
  const system = burstSystem(burst);
  const Chevron = isExpanded ? ChevronDown : ChevronRight;
  const label = `${isExpanded ? 'Collapse' : 'Expand'} ${burst.length} events`;
  return (
    <TableRow
      isOpen={isOpen}
      isSelected={isSelected}
      menuLabel={`Actions for ${burst.length} events`}
      onClick={onToggle}
      onOpenMenu={(at) => onOpenMenu(burst, at)}
    >
      <Cell className="flex-nowrap">
        <Chevron aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <TimeButton row={first} tz={tz} label={label} isExpanded={isExpanded} />
      </Cell>
      <Cell>
        <Actor row={first} onEditQuery={onEditQuery} />
      </Cell>
      <Cell>
        <Action action={first.action} verb={first.verb} noun={burstNoun(burst)} />
      </Cell>
      <Cell>{system && <Target target={system} onEditQuery={onEditQuery} />}</Cell>
      <Cell>
        <span className="text-muted-foreground">{burstFacts(burst)}</span>
      </Cell>
    </TableRow>
  );
}

const countSubjects = (burst: AuditLogRow[]) => new Set(burst.map((row) => row.subjectId)).size;

const burstSystem = (burst: AuditLogRow[]) =>
  burst[0]!.targets.find((target) => target.kind === 'system');

/** Several edits of one thing are not several things. */
function burstNoun(burst: AuditLogRow[]): string {
  const subjects = countSubjects(burst);
  return subjects > 1 ? `${subjects} ${burst[0]!.noun}s` : burst[0]!.noun;
}

function burstFacts(burst: AuditLogRow[]): string {
  const first = burst[0]!;
  const last = burst.at(-1)!;
  const span = Math.abs(Date.parse(first.occurredAt) - Date.parse(last.occurredAt));
  return [
    countSubjects(burst) !== burst.length && `${burst.length} events`,
    first.kind === 'signature.create' && 'one paste',
    first.action === 'removed' && 'one sweep',
    span < 1000 ? `${span} ms` : `${(span / 1000).toFixed(1)} s`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function TableRow({
  isOpen,
  isSelected,
  menuLabel,
  onClick,
  onOpenMenu,
  children,
}: {
  /** Its details are open. */
  isOpen: boolean;
  /** The keyboard acts on it. */
  isSelected: boolean;
  menuLabel: string;
  onClick: () => void;
  onOpenMenu: (at: DOMRect) => void;
  children: ReactNode;
}) {
  return (
    <tr
      onClick={onClick}
      onContextMenu={(event) => {
        event.preventDefault();
        onOpenMenu(new DOMRect(event.clientX, event.clientY));
      }}
      data-open={isOpen || undefined}
      data-selected={isSelected || undefined}
      className="cursor-pointer hover:bg-muted/40 data-open:bg-sky-400/15 data-selected:[&>td:first-child]:shadow-[inset_3px_0_0_var(--color-sky-400)] [&:last-child>td]:border-b-0 [&>td]:border-b [&>td]:border-border/60"
    >
      {children}
      <td className="p-0 align-top">
        <button
          type="button"
          aria-label={menuLabel}
          aria-haspopup="menu"
          onClick={(event) => {
            event.stopPropagation();
            onOpenMenu(event.currentTarget.getBoundingClientRect());
          }}
          className="mt-1.5 flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Ellipsis aria-hidden className="size-4" />
        </button>
      </td>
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
  if (!filter) return <span className="text-muted-foreground">{auditActorName(row)}</span>;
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
      <AuditTargetLabel target={target} />
    </button>
  );
}
