'use client';

import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, ShieldCheck, Swords } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  buildSigSearchResults,
  computeInChainSystemIds,
  type SigSortField,
  type SigSortDir,
} from '@/lib/map/sigSearch';
import { SIGNATURE_GROUP_CATALOG, labelForSignatureGroupKey } from '@/lib/map/signatureGroups';
import { effectiveSignatureActivity } from '@/lib/map/siteActivity';
import { formatAgoFromMs } from '@/lib/map/relativeTime';
import { systemClassColor } from '@/components/map/styling';
import { classTagLabel } from '@/lib/tagging/display';
import { cn } from '@/lib/utils';
import type {
  MapConnectionEdge,
  MapSignature,
  MapSystemNode,
  SigSearchFilters,
  SignatureActivity,
  SignatureClassKind,
  SignatureGroupKey,
  TagScheme,
} from '@/types';

const CLASS_KIND_TOGGLES: { kind: SignatureClassKind; label: string; title: string }[] = [
  { kind: 'anomaly', label: 'Anoms', title: 'Anomalies' },
  { kind: 'signature', label: 'Sigs', title: 'Signatures' },
];

// C13 (small shattered) and the five Drifter classes are all shattered space and
// share one toggle rather than six.
const SHATTERED_CLASSES = ['C13', 'C14', 'C15', 'C16', 'C17', 'C18'];

type SecurityClassOption = { key: string; label: string; title?: string; classes: string[] };

const SECURITY_CLASS_GROUPS: { heading: string; options: SecurityClassOption[] }[] = [
  {
    heading: 'Wormhole',
    options: [
      { key: 'C1', label: 'C1', classes: ['C1'] },
      { key: 'C2', label: 'C2', classes: ['C2'] },
      { key: 'C3', label: 'C3', classes: ['C3'] },
      { key: 'C4', label: 'C4', classes: ['C4'] },
      { key: 'C5', label: 'C5', classes: ['C5'] },
      { key: 'C6', label: 'C6', classes: ['C6'] },
    ],
  },
  {
    heading: 'K-Space',
    options: [
      { key: 'H',   label: 'HS', classes: ['H'] },
      { key: 'L',   label: 'LS', classes: ['L'] },
      { key: '0.0', label: 'NS', classes: ['0.0'] },
      { key: 'P',   label: 'P',  classes: ['P'] },
    ],
  },
  {
    heading: 'Shattered',
    options: [
      {
        key: 'shattered',
        label: 'Shattered',
        title: 'Shattered and Drifter systems (C13–C18)',
        classes: SHATTERED_CLASSES,
      },
    ],
  },
];

const ACTIVITY_LABELS: Record<'_all' | SignatureActivity, string> = {
  _all: 'Any',
  combat: 'Combat',
  exploration: 'Exploration',
};

function ActivityGlyph({ sig }: { sig: MapSignature }) {
  const activity = effectiveSignatureActivity(sig);
  if (!activity) return null;
  const Icon = activity === 'combat' ? Swords : ShieldCheck;
  const title = activity === 'combat' ? 'Combat site' : 'Exploration site';
  return (
    <span className="flex items-center justify-center" title={title}>
      <Icon
        className={cn('size-3.5', activity === 'combat' ? 'text-red-500' : 'text-emerald-500')}
      />
    </span>
  );
}

interface Props {
  signatures: MapSignature[];
  systems: MapSystemNode[];
  connections: MapConnectionEdge[];
  homeMapSystemId: string | null;
  filters: SigSearchFilters;
  onFiltersChange: (f: SigSearchFilters) => void;
  onNavigate: (systemId: string, sigId: string) => void;
  tagScheme: TagScheme;
}

export function SignatureSearchModule({
  signatures,
  systems,
  connections,
  homeMapSystemId,
  filters,
  onFiltersChange,
  onNavigate,
  tagScheme,
}: Props) {
  const [sortField, setSortField] = useState<SigSortField>('sigId');
  const [sortDir, setSortDir] = useState<SigSortDir>('asc');
  const [inputName, setInputName] = useState(filters.name);
  const [now, setNow] = useState(() => Date.now());
  const filtersRef = useRef(filters);
  useLayoutEffect(() => { filtersRef.current = filters; });

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      onFiltersChange({ ...filtersRef.current, name: inputName });
    }, 150);
    return () => clearTimeout(t);
  }, [inputName]); // eslint-disable-line react-hooks/exhaustive-deps

  const chainSystemIds = useMemo(
    () => computeInChainSystemIds(systems, connections, homeMapSystemId),
    [systems, connections, homeMapSystemId],
  );

  const rows = useMemo(
    () =>
      buildSigSearchResults(
        signatures,
        systems,
        filters,
        sortField,
        sortDir,
        now,
        chainSystemIds,
      ),
    [signatures, systems, filters, sortField, sortDir, now, chainSystemIds],
  );

  function handleSortHeader(field: SigSortField) {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  function toggleSecClasses(classes: string[]) {
    const current = filters.securityClasses;
    const active = classes.every((c) => current.includes(c));
    onFiltersChange({
      ...filters,
      securityClasses: active
        ? current.filter((c) => !classes.includes(c))
        : [...current, ...classes.filter((c) => !current.includes(c))],
    });
  }

  function toggleClassKind(kind: SignatureClassKind) {
    const key = kind === 'anomaly' ? 'includeAnomalies' : 'includeSignatures';
    onFiltersChange({ ...filters, [key]: !filters[key] });
  }

  function sortIcon(field: SigSortField) {
    if (sortField !== field) return null;
    return sortDir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />;
  }

  return (
    <Card className="flex h-full flex-col gap-3 p-3">
      {/* Filter bar */}
      <div className="flex shrink-0 flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">Name</label>
          <Input
            placeholder="Search…"
            value={inputName}
            onChange={(e) => setInputName(e.target.value)}
            className="h-7 w-40 text-xs"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">Group</label>
          <Select
            value={filters.groupKey ?? '_all'}
            onValueChange={(v) =>
              onFiltersChange({
                ...filters,
                groupKey: v === '_all' ? null : (v as SignatureGroupKey),
              })
            }
          >
            <SelectTrigger className="h-7 w-36 text-xs">
              <SelectValue>
                {filters.groupKey === null
                  ? 'All Types'
                  : (labelForSignatureGroupKey(filters.groupKey) ?? filters.groupKey)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Types</SelectItem>
              {SIGNATURE_GROUP_CATALOG.map((g) => (
                <SelectItem key={g.key} value={g.key}>
                  {g.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">Activity</label>
          <Select
            value={filters.activity ?? '_all'}
            onValueChange={(v) =>
              onFiltersChange({
                ...filters,
                activity: v === '_all' ? null : (v as SignatureActivity),
              })
            }
          >
            <SelectTrigger className="h-7 w-32 text-xs">
              <SelectValue>{ACTIVITY_LABELS[filters.activity ?? '_all']}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">Any</SelectItem>
              <SelectItem value="combat">Combat</SelectItem>
              <SelectItem value="exploration">Exploration</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">Max age (h)</label>
          <Input
            type="number"
            min={0}
            placeholder="Any"
            value={filters.maxAgeHours ?? ''}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                maxAgeHours: e.target.value === '' ? null : Number(e.target.value),
              })
            }
            className="h-7 w-28 text-xs"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">Type</label>
          <div className="flex flex-wrap gap-1">
            {CLASS_KIND_TOGGLES.map(({ kind, label, title }) => {
              const active =
                kind === 'anomaly' ? filters.includeAnomalies : filters.includeSignatures;
              return (
                <button
                  key={kind}
                  type="button"
                  title={title}
                  aria-pressed={active}
                  onClick={() => toggleClassKind(kind)}
                  className={`h-7 rounded-full border px-2 text-xs transition-colors ${
                    active
                      ? 'border-primary/40 bg-primary/15 text-foreground'
                      : 'border-border bg-transparent text-muted-foreground hover:bg-muted/40'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-muted-foreground">System class</label>
          <div className="flex flex-wrap gap-1">
            {SECURITY_CLASS_GROUPS.map((group) => (
              <div key={group.heading} className="flex items-center gap-1">
                {group.options.map((opt) => {
                  const active = opt.classes.every((c) => filters.securityClasses.includes(c));
                  const color = systemClassColor(opt.classes[0]);
                  return (
                    <Button
                      key={opt.key}
                      type="button"
                      variant="outline"
                      size="sm"
                      title={opt.title}
                      className="h-7 px-2 text-xs"
                      style={active ? { color, borderColor: color } : { color }}
                      onClick={() => toggleSecClasses(opt.classes)}
                    >
                      {opt.label}
                    </Button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {chainSystemIds && (
          <label
            className="flex h-7 cursor-pointer items-center gap-1.5 text-xs font-medium"
            title="Show only signatures in Home and systems connected to it by wormholes"
          >
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={filters.inChain}
              onChange={(e) => onFiltersChange({ ...filters, inChain: e.target.checked })}
            />
            Home chain only
          </label>
        )}
      </div>

      {/* Results table */}
      <div className="min-h-0 flex-1 overflow-y-auto rounded-md ring-1 ring-foreground/10">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="w-6 px-1 py-0.5" />
              <th
                className="w-16 px-2 py-0.5 text-left cursor-pointer select-none"
                onClick={() => handleSortHeader('sigId')}
              >
                <span className="inline-flex items-center gap-0.5">Sig{sortIcon('sigId')}</span>
              </th>
              <th className="w-20 px-2 py-0.5 text-left">Group</th>
              <th
                className="w-px whitespace-nowrap px-2 py-0.5 text-left cursor-pointer select-none"
                onClick={() => handleSortHeader('systemName')}
              >
                <span className="inline-flex items-center gap-0.5">System{sortIcon('systemName')}</span>
              </th>
              <th className="px-2 py-0.5 text-left">Name</th>
              <th
                className="w-24 px-2 py-0.5 text-left cursor-pointer select-none"
                onClick={() => handleSortHeader('age')}
              >
                <span className="inline-flex items-center gap-0.5">Age{sortIcon('age')}</span>
              </th>
              <th className="w-8 px-1 py-0.5" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-2 py-3 text-center text-xs text-muted-foreground"
                >
                  No signatures match your filters.
                </td>
              </tr>
            )}
            {rows.map(({ sig, system, ageMs }) => {
              const classTag = classTagLabel(system.security, system.tag, tagScheme);
              return (
                <tr
                  key={sig.id}
                  className="group border-t border-foreground/10 align-middle even:bg-foreground/[0.03] hover:bg-muted/30"
                >
                  <td className="px-1 py-px">
                    <ActivityGlyph sig={sig} />
                  </td>
                  <td className="px-2 py-px font-mono text-xs">{sig.sigId}</td>
                  <td className="px-2 py-px">
                    {labelForSignatureGroupKey(sig.groupKey) ?? '—'}
                  </td>
                  <td className="w-px whitespace-nowrap px-2 py-px">
                    {system.alias ?? system.name}
                    {classTag && (
                      <span
                        className="ml-1.5 shrink-0 text-xs font-bold"
                        style={{ color: systemClassColor(system.security) }}
                      >
                        {classTag}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-px">{sig.name ?? '—'}</td>
                  <td className="px-2 py-px text-xs text-muted-foreground tabular-nums">
                    {formatAgoFromMs(ageMs)}
                  </td>
                  <td className="px-1 py-px">
                    <Button
                      variant="default"
                      size="sm"
                      className="h-6 gap-1 px-2 text-xs opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                      onClick={() => onNavigate(system.id, sig.id)}
                      title={`Go to ${system.alias ?? system.name}`}
                    >
                      Go
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="shrink-0 text-xs text-muted-foreground">
        {rows.length} result{rows.length !== 1 ? 's' : ''}
      </p>
    </Card>
  );
}
