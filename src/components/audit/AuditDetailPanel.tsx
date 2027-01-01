'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { auditActorEdits } from '@/components/audit/AuditRowMenu';
import { targetSeparator, type EditAuditQuery } from '@/components/audit/AuditTable';
import { AuditTargetList, systemTextStyle } from '@/components/audit/AuditTargetLabel';
import { useAuditEvent, type useAuditReading } from '@/components/audit/useAuditData';
import { Button, buttonVariants } from '@/components/ui/button';
import { duration } from '@/lib/map/auditDescribe';
import { auditActorName } from '@/lib/map/auditQuery';
import { auditClock, localUtcOffset } from '@/lib/map/auditTime';
import { auditTraceHref } from '@/lib/map/auditTraceView';
import type { AuditLogRow, AuditView } from '@/types';

export interface AuditDetailPanelProps {
  mapId: string;
  /** Requests the event as part of what the page shows. */
  ask: ReturnType<typeof useAuditReading>['ask'];
  eventId: string;
  /** The log as it is shown, which the trace leads back to. */
  view: AuditView;
  /** The event's row when the table has it, shown while the rest loads. */
  loadedRow: AuditLogRow | null;
  onEditQuery: EditAuditQuery;
  /** Show everything that happened around this instant. */
  onShowAround: (iso: string) => void;
  /** Copy a link that opens this event in the current view. */
  onCopyLink: (eventId: string) => void;
  onClose: () => void;
}

export function AuditDetailPanel({
  mapId,
  ask,
  eventId,
  view,
  loadedRow,
  onEditQuery,
  onShowAround,
  onCopyLink,
  onClose,
}: AuditDetailPanelProps) {
  const { data, error } = useAuditEvent(mapId, ask, eventId);
  // The table can lose the row while the panel is open.
  const [lastLoaded, setLastLoaded] = useState(loadedRow);
  if (loadedRow !== null && loadedRow !== lastLoaded) setLastLoaded(loadedRow);
  const row = data?.row ?? loadedRow ?? lastLoaded;
  const traceHref =
    row && auditTraceHref(mapId, { type: row.subjectType, id: row.subjectId }, view);

  return (
    <aside
      aria-label="Event details"
      className="flex flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-card p-4 text-xs max-lg:fixed max-lg:inset-x-2 max-lg:bottom-2 max-lg:z-20 max-lg:max-h-[60vh] max-lg:shadow-lg lg:sticky lg:top-3 lg:max-h-[calc(100vh-1.5rem)] lg:w-[360px] lg:shrink-0"
    >
      <div className="flex items-start gap-2.5">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h2 className="text-[15px] font-semibold text-balance break-words text-foreground">
            {row ? (
              <>
                {[row.verb, row.noun].filter(Boolean).join(' ')}{' '}
                <AuditTargetList
                  targets={row.targets}
                  separator={targetSeparator(row.subjectType)}
                  quoteTitles
                />
              </>
            ) : (
              'Event details'
            )}
          </h2>
          <p className="font-mono text-[11px] break-words text-muted-foreground">
            {row && `${row.kind} · `}event #{eventId}
          </p>
        </div>
        <Button variant="outline" size="icon-xs" aria-label="Close details" onClick={onClose}>
          <X />
        </Button>
      </div>

      {row && (
        <>
          <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 [&>dt]:text-muted-foreground">
            <dt>EVE time</dt>
            <dd className="font-mono text-foreground">{fullClock(row.occurredAt, 'eve')}</dd>
            <dt>Local</dt>
            <dd className="font-mono">
              {fullClock(row.occurredAt, 'local')} ({localUtcOffset(row.occurredAt)})
            </dd>
            <dt>Age</dt>
            <dd>
              {data ? <Age key={data.now} now={data.now} occurredAt={row.occurredAt} /> : '…'}
            </dd>
            <ActorFacts row={row} />
            <dt>Source</dt>
            <dd>{row.source === 'automation' ? 'Automation' : 'Pilot'}</dd>
            {row.note && (
              <>
                <dt>Details</dt>
                <dd className="break-words text-foreground">{row.note}</dd>
              </>
            )}
          </dl>
          {row.changes.length > 0 && <Changes changes={row.changes} />}
          <div className="flex flex-wrap gap-1.5">
            {traceHref && (
              <Link href={traceHref} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                Trace lifespan
              </Link>
            )}
            <Button variant="outline" size="sm" onClick={() => onShowAround(row.occurredAt)}>
              Show ±5 min around this
            </Button>
            <Button variant="outline" size="sm" onClick={() => onCopyLink(row.id)}>
              Copy link to this event
            </Button>
            <ActorButtons row={row} onEditQuery={onEditQuery} />
          </div>
        </>
      )}

      {error && <p className="text-destructive">{error}</p>}
      {!data && !error && <p className="text-muted-foreground">Loading…</p>}
      {data && <StoredJson title="Stored payload" value={data.payload} />}
      {data?.audit && <StoredJson title="Stored extras" value={data.audit} />}
      {data?.jumpsHidden && (
        <p className="text-muted-foreground">
          Jumps through this connection are hidden during Blackout.
        </p>
      )}
    </aside>
  );
}

function fullClock(iso: string, tz: AuditView['tz']): string {
  const { date, time, ms } = auditClock(iso, tz);
  return `${date} ${time}.${ms}`;
}

/**
 * How long ago the event was, by the server's clock. The browser's own clock can be
 * wrong, so it only counts on from the `now` the event came with. Key it by `now`.
 */
function Age({ now, occurredAt }: { now: string; occurredAt: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - start), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{duration(Date.parse(now) - Date.parse(occurredAt) + elapsed)} ago</>;
}

function ActorFacts({ row }: { row: AuditLogRow }) {
  const { source, actor } = row;
  if (source === 'automation') return null;
  return (
    <>
      <dt>Actor</dt>
      <dd className={actor ? 'text-foreground' : undefined}>{auditActorName(row)}</dd>
      {actor && (
        <>
          <dt>Acting as</dt>
          <dd>{actor.actingName}</dd>
        </>
      )}
    </>
  );
}

function ActorButtons({ row, onEditQuery }: { row: AuditLogRow; onEditQuery: EditAuditQuery }) {
  const edits = auditActorEdits(row);
  if (!edits) return null;
  const who = row.source === 'automation' ? 'automation' : 'this actor';
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => onEditQuery(edits.only)}>
        Only {who}
      </Button>
      <Button variant="outline" size="sm" onClick={() => onEditQuery(edits.exclude)}>
        Exclude {who}
      </Button>
    </>
  );
}

function Changes({ changes }: { changes: AuditLogRow['changes'] }) {
  return (
    <table className="w-full table-fixed rounded-md border border-border text-left">
      <thead className="bg-muted/50 text-muted-foreground">
        <tr>
          {['Field', 'Before', 'After'].map((title) => (
            <th key={title} scope="col" className="px-2 py-1.5 font-medium first:w-1/4">
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&_tr]:border-t [&_tr]:border-border">
        {changes.map((change, i) => (
          <tr key={i} className="align-top">
            <th scope="row" className="px-2 py-1.5 font-normal break-words">
              {change.label}
            </th>
            <td
              className="px-2 py-1.5 font-mono break-words text-muted-foreground"
              style={systemTextStyle(change.fromSecurity)}
            >
              {change.from ?? <span title="Not recorded">unknown</span>}
            </td>
            <td
              className="px-2 py-1.5 font-mono break-words text-foreground"
              style={systemTextStyle(change.toSecurity)}
            >
              {change.to}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StoredJson({ title, value }: { title: string; value: unknown }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[11px] tracking-wide text-muted-foreground uppercase">{title}</h3>
      <pre className="max-h-80 overflow-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap">
        {JSON.stringify(value, null, 2)}
      </pre>
    </section>
  );
}
