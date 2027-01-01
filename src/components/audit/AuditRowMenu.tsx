'use client';

import type { KeyboardEvent, ReactNode } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { ContextMenu } from '@base-ui/react/context-menu';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import type { EditAuditQuery } from '@/components/audit/AuditTable';
import { auditShortcutKey } from '@/components/audit/useAuditShortcuts';
import { MenuGroup, MenuItem, MenuSeparator } from '@/components/ui/menu';
import { UNKNOWN_SYSTEM } from '@/lib/map/auditDescribe';
import { auditActorFilter, withAuditFilter } from '@/lib/map/auditQuery';
import { auditTraceHref } from '@/lib/map/auditTraceView';
import type { AuditLogRow, AuditQuery, AuditView } from '@/types';

type QueryEdit = (query: AuditQuery) => AuditQuery;

/** What the pivots of a row do. */
export interface AuditRowActions {
  mapId: string;
  /** The log as it is shown, which a trace leads back to. */
  view: AuditView;
  onNavigate: (href: Route) => void;
  onEditQuery: EditAuditQuery;
  /** Show everything that happened around this instant. */
  onShowAround: (iso: string) => void;
  /** Copy a link that opens this event in the current view. */
  onCopyLink: (eventId: string) => void;
  onCopyRow: (rows: AuditLogRow[]) => void;
}

/** One way to narrow the log down to a row, or to go on from it. */
export interface AuditPivot {
  label: string;
  /** The key that does the same, in lower case. */
  shortcut?: string;
  /** Set when `run` goes to another page. */
  href?: Route;
  run: () => void;
}

/** The edits that keep only, or leave out, events by whoever made this one. Null if hidden. */
export function auditActorEdits(
  row: Pick<AuditLogRow, 'source' | 'actor'>,
): { only: QueryEdit; exclude: QueryEdit } | null {
  const only = auditActorFilter(row);
  const exclude = auditActorFilter(row, true);
  if (!only || !exclude) return null;
  return {
    only: (query) => ({
      ...query,
      filters: [...query.filters.filter(({ key }) => key !== 'actor' && key !== 'source'), only],
    }),
    exclude: (query) => withAuditFilter(query, exclude),
  };
}

const onlySystem =
  (value: string): QueryEdit =>
  (query) => ({
    ...query,
    filters: [
      ...query.filters.filter(({ key }) => key !== 'system'),
      { key: 'system', value, exclude: false },
    ],
  });

/** The pivots that apply to a row of the table, in groups. A burst is given as its events. */
export function auditRowPivots(rows: AuditLogRow[], actions: AuditRowActions): AuditPivot[][] {
  const row = rows[0]!;
  const isOneSubject = rows.every(({ subjectId }) => subjectId === row.subjectId);
  const href = isOneSubject
    ? auditTraceHref(actions.mapId, { type: row.subjectType, id: row.subjectId }, actions.view)
    : null;
  const actor = auditActorEdits(row);
  const who = row.actor?.mainName ?? 'automation';
  // The events of a burst share their first system only.
  const systems = [
    ...new Set(row.targets.filter(({ kind }) => kind === 'system').map(({ label }) => label)),
  ]
    .slice(0, rows.length > 1 ? 1 : undefined)
    .filter((name) => name.trim() && name !== UNKNOWN_SYSTEM);

  return [
    [
      ...(href
        ? [
            {
              label: `Trace this ${row.subjectType}`,
              shortcut: 't',
              href,
              run: () => actions.onNavigate(href),
            },
          ]
        : []),
      {
        label: 'Show ±5 min around this',
        shortcut: 'a',
        run: () => actions.onShowAround(row.occurredAt),
      },
    ],
    [
      ...(actor
        ? [
            { label: `Only ${who}`, shortcut: 'f', run: () => actions.onEditQuery(actor.only) },
            {
              label: `Exclude ${who}`,
              shortcut: 'x',
              run: () => actions.onEditQuery(actor.exclude),
            },
          ]
        : []),
      ...systems.map((name) => ({
        label: `Only system ${name}`,
        run: () => actions.onEditQuery(onlySystem(name)),
      })),
    ],
    [
      ...(rows.length === 1
        ? [
            {
              label: 'Copy link to this event',
              shortcut: 'l',
              run: () => actions.onCopyLink(row.id),
            },
          ]
        : []),
      { label: 'Copy row as text', shortcut: 'c', run: () => actions.onCopyRow(rows) },
    ],
  ].filter((group) => group.length > 0);
}

export interface AuditRowMenuProps {
  isOpen: boolean;
  pivots: AuditPivot[][];
  /** Where on the screen the menu was asked for. */
  at: DOMRect;
  /** Called while the menu still has the focus, which it gives to nothing by itself. */
  onClose: () => void;
}

/** The pivots of one row as a menu, whose keys work while it is open too. */
export function AuditRowMenu({ isOpen, pivots, at, onClose }: AuditRowMenuProps) {
  const onKeyDown = (event: KeyboardEvent) => {
    const key = auditShortcutKey(event);
    const pivot = key && pivots.flat().find(({ shortcut }) => shortcut === key);
    if (!pivot) return;
    event.preventDefault();
    // The menu would look for an item that begins with the letter.
    event.stopPropagation();
    onClose();
    pivot.run();
  };

  return (
    <ContextMenu.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          anchor={{ getBoundingClientRect: () => at }}
          side="bottom"
          align="start"
          className="z-50 outline-none"
        >
          <MenuPrimitive.Popup
            data-slot="audit-row-menu"
            aria-label="Row actions"
            onKeyDownCapture={onKeyDown}
            // Without a trigger it would go to whichever control had it before some earlier popup.
            finalFocus={false}
            className="w-72 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md transition duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0"
          >
            {pivots.map((group, i) => (
              <MenuGroup key={i}>
                {i > 0 && <MenuSeparator />}
                {group.map(({ label, shortcut, href, run }) => (
                  <MenuItem
                    key={label}
                    {...(href ? { render: <Link href={href} /> } : { onClick: run })}
                  >
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {shortcut && <Kbd>{shortcut.toUpperCase()}</Kbd>}
                  </MenuItem>
                ))}
              </MenuGroup>
            ))}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </ContextMenu.Root>
  );
}

/** A key as it is printed on a keyboard. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-b-2 border-border bg-muted/50 px-1.5 font-mono text-[11px] text-foreground">
      {children}
    </kbd>
  );
}
