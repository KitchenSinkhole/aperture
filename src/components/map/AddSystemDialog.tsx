'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MapPin, Search } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { fetchSystemNeighbourhood, searchSystemsOnServer } from '@/lib/map/client';
import { useMapActiveChar } from './MapActiveCharContext';
import { systemSecurityColor } from './styling';
import type { SystemNeighbourhood, SystemSearchResult } from '@/types';

const DEBOUNCE_MS = 200;

/**
 * "Add system manually" dialog — search the universe by name and
 * place a solar system on the map without a tracked character jumping a
 * wormhole into it. Selecting a result calls `onAdd(systemId)`; `MapCanvas`
 * owns the actual POST + optimistic apply and the placement position.
 */
export function AddSystemDialog({
  open,
  onOpenChange,
  mapId,
  existingSystemIds,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mapId: string;
  /** EVE solar-system ids already visible on the map — flagged in the list. */
  existingSystemIds: Set<number>;
  onAdd: (systemId: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SystemSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [here, setHere] = useState<SystemNeighbourhood | null>(null);
  // Drops out-of-order responses: only the latest issued request may commit.
  const requestSeq = useRef(0);

  // Debounced search. State updates happen inside the timer callback (not the
  // effect body) so the run keeps its own seq token and we don't trip the
  // synchronous-setState-in-effect rule. A query under 2 chars resolves to empty
  // without a round trip (the server would return [] anyway). `loading` is set
  // eagerly in the input handler so the spinner appears on the first keystroke.
  useEffect(() => {
    const trimmed = query.trim();
    const seq = ++requestSeq.current;
    const timer = setTimeout(async () => {
      const data = trimmed.length < 2 ? [] : await fetchResults(trimmed);
      if (seq !== requestSeq.current) return;
      setResults(data);
      setActiveIndex(0);
      setLoading(false);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);

    async function fetchResults(q: string): Promise<SystemSearchResult[]> {
      const result = await searchSystemsOnServer({ mapId, query: q });
      return result.ok ? result.data : [];
    }
  }, [query, mapId]);

  const { activeCharSystemId } = useMapActiveChar();

  useEffect(() => {
    if (!open || activeCharSystemId == null) return;
    let cancelled = false;
    void fetchSystemNeighbourhood({ mapId, systemId: activeCharSystemId }).then((result) => {
      if (!cancelled && result.ok) setHere(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, activeCharSystemId, mapId]);

  const current = here != null && here.system.id === activeCharSystemId ? here : null;
  const suggestion =
    current != null && !existingSystemIds.has(current.system.id) ? current.system : null;
  const neighbours = useMemo(
    () => (current ? current.neighbours.filter((n) => !existingSystemIds.has(n.id)) : []),
    [current, existingSystemIds],
  );
  const neighbourOffset = suggestion ? 1 : 0;

  const searching = query.trim().length >= 2;
  const rows = useMemo(
    () => (searching ? results : [...(suggestion ? [suggestion] : []), ...neighbours]),
    [searching, results, suggestion, neighbours],
  );
  // Suggestion rows can shrink under an open dialog (pilot jumps, a teammate
  // adds a neighbour), so a remembered index may point past the end.
  const active = Math.min(activeIndex, rows.length - 1);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      // Reset on close so the next open starts clean (all close paths — X,
      // overlay, Esc, selection — route through here).
      if (!next) {
        setQuery('');
        setResults([]);
        setLoading(false);
        setActiveIndex(0);
      }
      onOpenChange(next);
    },
    [onOpenChange],
  );

  const choose = useCallback(
    (systemId: number) => {
      onAdd(systemId);
      handleOpenChange(false);
    },
    [onAdd, handleOpenChange],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (rows.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((active + 1) % rows.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((active - 1 + rows.length) % rows.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const picked = rows[active];
        if (picked) choose(picked.id);
      }
    },
    [rows, active, choose],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add system</DialogTitle>
          <DialogDescription>
            Search by name to place a system on the map without jumping a connection.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          {loading && (
            <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
          <Input
            autoFocus
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              setLoading(next.trim().length >= 2);
            }}
            onKeyDown={onKeyDown}
            placeholder="System name, e.g. Jita or J123456"
            className="pl-8"
          />
        </div>

        {!searching && rows.length > 0 ? (
          <div className="flex flex-col gap-3">
            {suggestion && (
              <div className="flex flex-col gap-1.5">
                <SectionLabel>Current Location</SectionLabel>
                <button
                  type="button"
                  onClick={() => choose(suggestion.id)}
                  onMouseEnter={() => setActiveIndex(0)}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-left text-xs ring-1 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                    active === 0
                      ? 'bg-muted/80 ring-foreground/30'
                      : 'bg-muted/40 ring-foreground/15'
                  }`}
                >
                  <MapPin className="size-4 shrink-0 text-muted-foreground" />
                  <SystemRowText system={suggestion} />
                </button>
              </div>
            )}
            {neighbours.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <SectionLabel>Neighbouring Systems</SectionLabel>
                <ul className="max-h-[40vh] overflow-auto rounded-md ring-1 ring-foreground/10">
                  {neighbours.map((s, i) => {
                    const index = i + neighbourOffset;
                    return (
                      <li key={s.id} className="border-t border-foreground/10 first:border-t-0">
                        <ResultButton
                          system={s}
                          active={index === active}
                          onChoose={() => choose(s.id)}
                          onHover={() => setActiveIndex(index)}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-[50vh] overflow-auto rounded-md ring-1 ring-foreground/10">
            {rows.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                {!searching
                  ? 'Type at least two characters to search.'
                  : loading
                    ? 'Searching…'
                    : 'No matching systems.'}
              </div>
            ) : (
              <ul>
                {rows.map((s, i) => (
                  <li key={s.id} className="border-t border-foreground/10 first:border-t-0">
                    <ResultButton
                      system={s}
                      onMap={existingSystemIds.has(s.id)}
                      active={i === active}
                      onChoose={() => choose(s.id)}
                      onHover={() => setActiveIndex(i)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
      {children}
    </span>
  );
}

function ResultButton({
  system,
  onMap = false,
  active,
  onChoose,
  onHover,
}: {
  system: SystemSearchResult;
  onMap?: boolean;
  active: boolean;
  onChoose: () => void;
  onHover: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChoose}
      onMouseEnter={onHover}
      className={`flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-xs ${
        active ? 'bg-muted/70' : 'hover:bg-muted/40'
      }`}
    >
      <SystemRowText system={system} onMap={onMap} />
    </button>
  );
}

function SystemRowText({ system, onMap = false }: { system: SystemSearchResult; onMap?: boolean }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-foreground">
          {system.name}
          {onMap && (
            <span className="ml-2 text-[10px] font-normal text-muted-foreground">on map</span>
          )}
        </span>
        <span className="truncate text-muted-foreground">
          {system.regionName} / {system.constellationName}
        </span>
      </span>
      <span
        className="shrink-0 font-mono font-semibold tabular-nums"
        style={{ color: systemSecurityColor(system.security, system.securityStatus) }}
      >
        {system.security ?? '—'}
      </span>
    </>
  );
}
