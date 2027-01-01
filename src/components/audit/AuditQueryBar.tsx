'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Search, X } from 'lucide-react';
import type { EditAuditQuery } from '@/components/audit/AuditTable';
import { useAuditShortcuts } from '@/components/audit/useAuditShortcuts';
import { useAuditActorsHidden, useAuditSuggestions } from '@/components/audit/useAuditData';
import { Button } from '@/components/ui/button';
import {
  auditFilterBeingTyped,
  isSameFilter,
  parseAuditQuery,
  toggleAuditFilter,
  withAuditFilter,
  withAuditText,
} from '@/lib/map/auditQuery';
import { cn } from '@/lib/utils';
import type { AuditFilterKey, AuditQuery, AuditQueryError, AuditSuggestKey } from '@/types';

/** Suggestions can take the server most of a second, so they wait for a pause in typing. */
const SUGGEST_DELAY_MS = 250;

const SUGGESTED: Record<AuditSuggestKey, string> = {
  actor: 'Pilots',
  system: 'Systems',
  sig: 'Signatures',
};

const FILTER_HELP: Record<AuditFilterKey, string> = {
  actor: 'Pilot, rolled up to the main. Alts match too.',
  system: 'Any system touched, both ends of a hole.',
  sig: 'Signature ID, whole or partial.',
  type: 'system, connection, signature, note, access, map',
  action: 'added, changed, removed',
  field: 'What changed: mass, eol, type, status, tag and more',
  source: 'pilot, automation',
};

export interface AuditQueryBarProps {
  mapId: string;
  /** What the URL's query asks for. */
  query: AuditQuery;
  /** What is wrong with the view in the URL. */
  errors: AuditQueryError[];
  /** The view's range as URL parameters. Suggestions come from its events. */
  rangeParams: string;
  /** Whether Blackout hides actors, or null if no answer for the view has said. */
  actorsHidden: boolean | null;
  onEditQuery: EditAuditQuery;
  /** Removes every filter and word from the query. */
  onClear: () => void;
}

export function AuditQueryBar({
  mapId,
  query,
  errors,
  rangeParams,
  actorsHidden: viewActorsHidden,
  onEditQuery,
  onClear,
}: AuditQueryBarProps) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  // Only what is not in the query yet: a part that is done becomes a chip.
  const [draft, setDraft] = useState('');
  const [draftErrors, setDraftErrors] = useState<AuditQueryError[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [activeValue, setActiveValue] = useState<string | null>(null);
  const [hasTypedActor, setHasTypedActor] = useState(false);

  // A view that cannot be read is never requested, and a refused one does not say.
  const asked = useAuditActorsHidden(mapId, viewActorsHidden === null && hasTypedActor);
  const actorsHidden = viewActorsHidden ?? asked.actorsHidden;

  const typing = auditFilterBeingTyped(draft);
  const isActor = typing?.key === 'actor';
  const isUnavailable = isActor && actorsHidden === true;
  const isUndecided = isActor && actorsHidden === null && !asked.error;
  const { suggestions, matching, error } = useTypedSuggestions(
    mapId,
    rangeParams,
    isOpen && !isUnavailable && !isUndecided ? typing : null,
    activeValue,
  );
  const active = suggestions?.findIndex(({ value }) => value === activeValue) ?? -1;
  const hasList = isOpen && !!suggestions?.length;

  const problems = [...errors, ...draftErrors];
  const hasQuery = query.filters.length > 0 || query.text.length > 0 || errors.length > 0;

  useAuditShortcuts((key) => {
    if (key === '/') inputRef.current?.focus();
    return key === '/';
  });

  const type = (text: string) => {
    setDraft(text);
    setDraftErrors([]);
    setActiveValue(null);
    if (/actor:/i.test(text)) setHasTypedActor(true);
  };

  /** Move what is typed into the query, or nothing of it while a part cannot be read. */
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = parseAuditQuery(draft);
    setIsOpen(false);
    setDraftErrors(typed.errors);
    if (typed.errors.length > 0) return;
    setDraft('');
    onEditQuery((current) =>
      typed.query.text.reduce(withAuditText, typed.query.filters.reduce(withAuditFilter, current)),
    );
  };

  const pick = (value: string) => {
    if (!typing) return;
    const { key, exclude, start } = typing;
    type(draft.slice(0, start));
    setIsOpen(false);
    onEditQuery((current) => withAuditFilter(current, { key, value, exclude }));
  };

  /** Removing a chip removes its focused button too, so the focus moves on. */
  const removeChip: EditAuditQuery = (edit) => {
    onEditQuery(edit);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // An input method uses these keys for its own list.
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      setIsOpen(false);
    } else if (event.key === 'Enter') {
      if (!isOpen || active < 0) return;
      event.preventDefault();
      pick(suggestions![active]!.value);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
      if (!suggestions?.length) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const from = active < 0 && step < 0 ? 0 : active;
      const next = (from + step + suggestions.length) % suggestions.length;
      setActiveValue(suggestions[next]!.value);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <form
        role="search"
        onSubmit={submit}
        className="relative flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 focus-within:border-ring"
      >
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        {query.filters.map((filter, i) => (
          <Chip
            key={i}
            name={filter.key}
            value={filter.value}
            isExcluded={filter.exclude}
            isIgnored={actorsHidden === true && filter.key === 'actor'}
            onRemove={() =>
              removeChip((current) =>
                current.filters.some((f) => isSameFilter(f, filter))
                  ? toggleAuditFilter(current, filter)
                  : current,
              )
            }
          />
        ))}
        {query.text.map((text, i) => (
          <Chip
            key={`text-${i}`}
            name="text"
            value={text}
            onRemove={() =>
              removeChip((current) => ({
                ...current,
                text: current.text.filter((t) => t !== text),
              }))
            }
          />
        ))}
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Search the audit log"
          aria-autocomplete="list"
          aria-expanded={hasList}
          aria-controls={hasList ? `${id}-list` : undefined}
          aria-activedescendant={hasList && active >= 0 ? `${id}-${active}` : undefined}
          aria-invalid={draftErrors.length > 0 || undefined}
          aria-describedby={`${id}-problems`}
          autoComplete="off"
          spellCheck={false}
          placeholder="Search everything shown, or type actor:sable  system:J105961  field:mass  -action:added"
          value={draft}
          onChange={(event) => {
            type(event.target.value);
            setIsOpen(true);
          }}
          onClick={() => setIsOpen(true)}
          onKeyDown={onKeyDown}
          onBlur={() => setIsOpen(false)}
          className="min-w-0 flex-[1_1_320px] bg-transparent px-1 py-1.5 text-foreground outline-none placeholder:text-muted-foreground"
        />
        {(hasQuery || draft !== '') && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              type('');
              setIsOpen(false);
              if (hasQuery) onClear();
              inputRef.current?.focus();
            }}
          >
            Clear all
          </Button>
        )}

        {isOpen && (
          <div
            // Pressing the mouse here must not take the focus, as losing it closes the panel.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute inset-x-0 top-full z-30 mt-1 max-h-[70vh] max-w-xl overflow-y-auto rounded-lg border border-border bg-popover py-1.5 text-xs text-popover-foreground shadow-lg"
          >
            {typing && (
              <section className="mb-1.5 border-b border-border pb-1.5">
                {isUnavailable ? (
                  <p className="px-3 py-1 text-muted-foreground">
                    Actor filters are unavailable during Blackout.
                  </p>
                ) : (
                  <>
                    <PanelTitle>
                      {SUGGESTED[typing.key]}
                      {matching && ` matching “${matching}”`}
                    </PanelTitle>
                    {!suggestions || suggestions.length === 0 ? (
                      <p role="status" className="px-3 py-1 text-muted-foreground">
                        {error ?? (suggestions ? 'None in this time range.' : 'Searching…')}
                      </p>
                    ) : (
                      <ul id={`${id}-list`} role="listbox" aria-label={SUGGESTED[typing.key]}>
                        {suggestions.map(({ value, label, hint, count }, i) => (
                          <li
                            key={value}
                            id={`${id}-${i}`}
                            role="option"
                            aria-selected={i === active}
                            onClick={() => pick(value)}
                            className="flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1.5 hover:bg-accent aria-selected:bg-accent"
                          >
                            <span className="min-w-0 break-words text-foreground">
                              {label}
                              {hint && <span className="ml-1.5 text-muted-foreground">{hint}</span>}
                            </span>
                            <span className="font-mono text-muted-foreground">
                              {count.toLocaleString('en-US')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </section>
            )}
            <PanelTitle>Filters</PanelTitle>
            <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 px-3 py-1">
              {Object.entries(FILTER_HELP).map(([key, help]) => (
                <div key={key} className="contents">
                  <dt className="font-mono text-sky-300">{key}:</dt>
                  <dd className="text-muted-foreground">{help}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-1.5 border-t border-border px-3 pt-2 pb-0.5 text-muted-foreground">
              Press Enter to apply. Put - in front of a filter to exclude it, and quotes around a
              value with spaces. Plain words search everything shown in a row.
            </p>
          </div>
        )}
      </form>

      <div id={`${id}-problems`} role="alert" className="px-1 text-destructive empty:hidden">
        {problems.map(({ token, message }, i) => (
          <p key={i}>
            <code className="break-all">{token}</code>: {message}
          </p>
        ))}
      </div>
      {actorsHidden && (
        <p className="px-1 text-muted-foreground">
          Blackout is in effect. Who made each change is hidden until it lifts, and actor filters
          are unavailable.
        </p>
      )}
    </div>
  );
}

/**
 * Suggestions for the filter being typed. While the next ones load, those for a shorter
 * text of the same filter stay, so `matching` says which text they match. They also stay
 * while `chosen` is one of them, so that Enter adds what is highlighted.
 */
function useTypedSuggestions(
  mapId: string,
  rangeParams: string,
  typing: { key: AuditSuggestKey; typed: string } | null,
  chosen: string | null,
) {
  const key = typing?.key ?? null;
  const typed = typing?.typed ?? '';
  const [asked, setAsked] = useState({ key, typed });

  let params: string | null = null;
  if (key !== null && asked.key === key) {
    const search = new URLSearchParams(rangeParams);
    search.set('key', key);
    search.set('q', asked.typed);
    params = search.toString();
  }
  const { data, error } = useAuditSuggestions(mapId, params);

  const isHeld = !!data?.some(({ value }) => value === chosen);
  useEffect(() => {
    if (isHeld) return;
    const timer = setTimeout(() => setAsked({ key, typed }), SUGGEST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [key, typed, isHeld]);

  return { suggestions: data, matching: asked.key === key ? asked.typed : typed, error };
}

function Chip({
  name,
  value,
  isExcluded = false,
  isIgnored = false,
  onRemove,
}: {
  name: string;
  value: string;
  isExcluded?: boolean;
  isIgnored?: boolean;
  onRemove: () => void;
}) {
  const label = isExcluded ? `not ${name}` : name;
  return (
    <span
      title={isIgnored ? 'Ignored during Blackout' : undefined}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-md border py-0.5 pr-0.5 pl-2 text-xs',
        isExcluded ? 'border-destructive/40 bg-destructive/10' : 'border-border bg-muted/50',
        isIgnored && 'opacity-50',
      )}
    >
      <span className={cn('shrink-0', isExcluded ? 'text-red-300' : 'text-muted-foreground')}>
        {label}
      </span>
      <span className="truncate font-mono text-foreground">{value}</span>
      <button
        type="button"
        aria-label={`Remove ${label} ${value}`}
        onClick={onRemove}
        className="rounded p-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </span>
  );
}

function PanelTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="px-3 py-1 text-[11px] tracking-wide text-muted-foreground uppercase">
      {children}
    </h2>
  );
}
