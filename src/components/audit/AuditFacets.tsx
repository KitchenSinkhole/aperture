'use client';

import type { ReactNode } from 'react';
import { Cog } from 'lucide-react';
import { ACTION_STYLE, type EditAuditQuery } from '@/components/audit/AuditTable';
import { Button } from '@/components/ui/button';
import { isSameFilter, toggleAuditFilter } from '@/lib/map/auditQuery';
import type { AuditAction, AuditFilter, AuditQuery, AuditSubjectType, AuditSummary } from '@/types';

const TYPES: [AuditSubjectType, string][] = [
  ['system', 'System'],
  ['connection', 'Connection'],
  ['signature', 'Signature'],
  ['note', 'Note'],
  ['access', 'Access'],
  ['map', 'Map'],
];
const ACTIONS: [AuditAction, string][] = [
  ['added', 'Added'],
  ['changed', 'Changed'],
  ['removed', 'Removed'],
];

export interface AuditFacetsProps {
  query: AuditQuery;
  /** The counts of the view, or null while there are none. */
  facets: AuditSummary['facets'] | null;
  onEditQuery: EditAuditQuery;
}

export function AuditFacets({ query, facets, onEditQuery }: AuditFacetsProps) {
  const toggleFor = (filter: AuditFilter) => ({
    isOn: query.filters.some((f) => isSameFilter(f, filter)),
    onToggle: () => onEditQuery((current) => toggleAuditFilter(current, filter)),
  });

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <FacetGroup label="Type">
        {TYPES.map(([value, label]) => (
          <Facet
            key={value}
            count={facets?.type[value]}
            {...toggleFor({ key: 'type', value, exclude: false })}
          >
            {label}
          </Facet>
        ))}
      </FacetGroup>
      <FacetGroup label="Action">
        {ACTIONS.map(([value, label]) => {
          const toggle = toggleFor({ key: 'action', value, exclude: false });
          const { glyph, text } = ACTION_STYLE[value];
          return (
            <Facet key={value} count={facets?.action[value]} {...toggle}>
              <span aria-hidden className={toggle.isOn ? 'font-mono' : `font-mono ${text}`}>
                {glyph}
              </span>
              {label}
            </Facet>
          );
        })}
      </FacetGroup>
      <Facet
        count={facets?.automation}
        {...toggleFor({ key: 'source', value: 'automation', exclude: true })}
      >
        <Cog aria-hidden />
        Hide automation
      </Facet>
    </div>
  );
}

function FacetGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden className="text-xs text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}

function Facet({
  count,
  isOn,
  onToggle,
  children,
}: {
  count: number | undefined;
  isOn: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <Button variant={isOn ? 'default' : 'outline'} size="sm" aria-pressed={isOn} onClick={onToggle}>
      {children}
      {/* Keeps its place while the counts load, so the row does not jump on every change. */}
      <span className="min-w-[2ch] text-right font-mono text-[11px] tabular-nums opacity-70">
        {count === undefined ? '–' : count.toLocaleString('en-US')}
      </span>
    </Button>
  );
}
