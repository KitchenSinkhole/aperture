'use client';

import { useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { AuditZoneSwitch } from '@/components/audit/AuditRangePicker';
import { targetSeparator } from '@/components/audit/AuditTable';
import { AuditTargetList } from '@/components/audit/AuditTargetLabel';
import { AuditTraceLanes, eolText, jumpsMissing } from '@/components/audit/AuditTraceLanes';
import { AuditTraceTimeline } from '@/components/audit/AuditTraceTimeline';
import { useAuditTrace } from '@/components/audit/useAuditData';
import { Button, buttonVariants } from '@/components/ui/button';
import { formatWormholeMass } from '@/lib/eve/wormholeFormat';
import { AUDIT_CAUSE_LABELS, count, duration } from '@/lib/map/auditDescribe';
import { AUDIT_DEFAULT_QUERY } from '@/lib/map/auditQuery';
import { auditClock } from '@/lib/map/auditTime';
import {
  auditCompleteFrom,
  auditJumpRuns,
  auditLogHref,
  auditTraceLogView,
} from '@/lib/map/auditTraceView';
import { cn } from '@/lib/utils';
import type {
  AuditTraceConnection,
  AuditTraceMoment,
  AuditTracePerson,
  AuditTraceType,
  AuditView,
} from '@/types';

type Trace = NonNullable<ReturnType<typeof useAuditTrace>['data']>;
type Zone = AuditView['tz'];

export interface AuditTraceProps {
  mapId: string;
  mapName: string;
  type: AuditTraceType;
  subjectId: string;
}

/** Set a parameter of the page's URL, or remove it. */
function setParam(name: string, value: string | null, { replace = false } = {}) {
  const params = new URLSearchParams(window.location.search);
  if (value === null) params.delete(name);
  else params.set(name, value);
  const url = `${window.location.pathname}${params.size > 0 ? `?${params}` : ''}`;
  // Next.js follows these calls, so `useSearchParams` updates without a server round trip.
  if (replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
}

export function AuditTrace({ mapId, mapName, type, subjectId }: AuditTraceProps) {
  const params = useSearchParams();
  const tz: Zone = params.get('tz') === 'local' ? 'local' : 'eve';
  const include = {
    signatures: params.get('signatures') !== 'off',
    jumps: params.get('jumps') !== 'off',
    nearby: params.get('nearby') === 'on',
  };
  const { data, error, isLoading, retry } = useAuditTrace(mapId, { type, id: subjectId }, include);
  const connection = data?.connection;
  const runs = useMemo(
    () => auditJumpRuns(connection?.jumps ?? [], !!connection?.isJumpListCapped),
    [connection],
  );

  return (
    <div className="flex flex-col gap-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        <Link
          href={auditLogHref(mapId, { q: AUDIT_DEFAULT_QUERY, tz })}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          <ArrowLeft />
          Audit log
        </Link>
        <span className="text-muted-foreground">
          Lifespan of a {type} on{' '}
          <Link href={`/map/${mapId}`} className="hover:underline">
            {mapName}
          </Link>
        </span>
        <h1 className="min-w-0 text-lg font-semibold break-words text-foreground">
          {data && data.subject.targets.length > 0 ? (
            <AuditTargetList targets={data.subject.targets} separator={targetSeparator(type)} />
          ) : (
            `${type} #${subjectId}`
          )}
        </h1>
        {connection?.wormholeCode && (
          <Badge className="font-mono text-foreground">{connection.wormholeCode}</Badge>
        )}
        {connection?.isStatic && <Badge>static</Badge>}
        {data && <StatusBadge trace={data} />}
        <div className="ml-auto">
          <AuditZoneSwitch
            tz={tz}
            onChange={(next) => setParam('tz', next === 'local' ? next : null, { replace: true })}
          />
        </div>
      </div>

      {data?.actorsHidden && (
        <p className="text-amber-400">
          Blackout is in effect. Who made each change
          {type === 'connection' && ', and every jump through the connection,'} is hidden until it
          lifts.
        </p>
      )}

      {data && (
        <>
          <Tiles trace={data} tz={tz} />
          {connection && (
            <AuditTraceLanes connection={connection} runs={runs} events={data.events} tz={tz} />
          )}
        </>
      )}

      <div className="flex flex-wrap items-start gap-3.5">
        {data ? (
          <AuditTraceTimeline
            mapId={mapId}
            subjectType={type}
            events={data.events}
            runs={include.jumps ? runs : []}
            until={data.summary.status === 'alive' ? data.now : null}
            isNearbyCapped={data.isNearbyCapped}
            completeFrom={auditCompleteFrom(data, include.nearby)}
            tz={tz}
          />
        ) : (
          <div className="flex min-w-0 flex-[999_1_620px] items-center justify-center gap-3 rounded-lg border border-border bg-card/50 py-9">
            {error && !isLoading ? (
              <>
                <span role="alert" className="text-destructive">
                  {error}
                </span>
                <Button variant="outline" size="sm" onClick={retry}>
                  Try again
                </Button>
              </>
            ) : (
              <span role="status" className="text-muted-foreground">
                Loading…
              </span>
            )}
          </div>
        )}

        <aside
          aria-label="Trace options"
          className="flex min-w-0 flex-[1_1_280px] flex-col gap-3.5"
        >
          {data?.people && data.people.length > 0 && (
            <People people={data.people} isJumpListCapped={!!connection?.isJumpListCapped} />
          )}
          {data && data.stints.length > 0 && <Stints trace={data} tz={tz} />}
          {(type === 'connection' || type === 'system') && (
            <AsideCard title="Include in this trace">
              {type === 'connection' && (
                <>
                  <Toggle
                    label="Signatures linked to this connection"
                    isOn={include.signatures}
                    onChange={(isOn) => setParam('signatures', isOn ? null : 'off')}
                  />
                  {!data?.actorsHidden && (
                    <Toggle
                      label="Jumps from the mass log"
                      isOn={include.jumps}
                      onChange={(isOn) => setParam('jumps', isOn ? null : 'off')}
                    />
                  )}
                </>
              )}
              <Toggle
                label={
                  type === 'system' ? 'Everything in this system' : 'Everything in both end systems'
                }
                isOn={include.nearby}
                onChange={(isOn) => setParam('nearby', isOn ? 'on' : null)}
              />
              {data && isLoading && (
                <p role="status" className="text-xs text-muted-foreground">
                  Loading…
                </p>
              )}
            </AsideCard>
          )}
          {data && data.events.length > 0 && (
            <AsideCard title="In the audit log">
              <p className="text-xs text-muted-foreground">
                No filter of the log finds the events of this {type} alone, so this opens the time
                of this trace with the closest filters there are. It can list other events too.
              </p>
              <Link
                href={auditLogHref(mapId, { ...auditTraceLogView(data), tz })}
                className="text-xs text-primary hover:underline"
              >
                Open{' '}
                {data.events.length === 1
                  ? 'this event'
                  : `these ${count(data.events.length, 'event')}`}{' '}
                in the log
              </Link>
            </AsideCard>
          )}
        </aside>
      </div>
    </div>
  );
}

function StatusBadge({ trace: { summary } }: { trace: Trace }) {
  if (summary.status === 'lost') return <Badge className="text-red-400">Gone</Badge>;
  if (summary.status === 'ended') return <Badge className="text-red-400">Removed</Badge>;
  if (summary.isHidden) return <Badge className="text-amber-400">Hidden</Badge>;
  return <Badge className="text-emerald-400">Alive</Badge>;
}

const LIST = new Intl.ListFormat('en-GB');

function Tiles({ trace, tz }: { trace: Trace; tz: Zone }) {
  const { subject, summary, connection, stints, people } = trace;
  const isAlive = summary.status === 'alive';
  const pilots = people?.filter(({ who, changes }) => who === 'pilot' && changes > 0).length;
  const changedBy = (kind: AuditTracePerson['who']) =>
    people?.some(({ who, changes }) => who === kind && changes > 0);

  let lived = isAlive ? 'so far' : null;
  if (subject.type === 'system' && stints.length > 1)
    lived = `over ${count(stints.length, 'stay')}`;
  return (
    <dl className="flex flex-wrap gap-2.5">
      <Tile title="Born" note={summary.born && madeBy(trace, summary.born)}>
        {summary.born ? <Moment at={summary.born.at} tz={tz} /> : 'Unknown'}
      </Tile>
      <Tile title="Died" note={endNote(trace)}>
        {summary.died ? (
          <Moment at={summary.died.at} tz={tz} />
        ) : summary.status === 'lost' ? (
          'At an unknown time'
        ) : summary.isHidden ? (
          'Hidden'
        ) : (
          'Alive'
        )}
      </Tile>
      <Tile title="Lived" note={summary.livedMs === null ? null : lived}>
        {summary.livedMs === null ? 'Unknown' : duration(summary.livedMs)}
      </Tile>
      {connection && !isAlive && (
        <Tile title="Cause of death" note={lastState(connection)}>
          <span className="inline-block first-letter:uppercase">
            {connection.cause ? AUDIT_CAUSE_LABELS[connection.cause] : 'not recorded'}
          </span>
        </Tile>
      )}
      <Tile
        title="Changes"
        note={
          pilots !== undefined &&
          LIST.format(
            [
              pilots > 0 && count(pilots, 'pilot'),
              changedBy('deleted') && 'deleted pilots',
              changedBy('automation') && 'automation',
            ].filter((part) => typeof part === 'string'),
          )
        }
      >
        {count(summary.changes, 'event')}
      </Tile>
      {connection && <JumpTile connection={connection} isAlive={isAlive} />}
    </dl>
  );
}

function JumpTile({ connection, isAlive }: { connection: AuditTraceConnection; isAlive: boolean }) {
  const { jumps, isJumpListCapped } = connection;
  const missing = jumpsMissing(connection);
  if (missing || !jumps) {
    return (
      <Tile
        title="Jumps"
        note={
          !connection.jumpsHidden && !jumps && !isAlive && 'None were stored when it was removed.'
        }
      >
        <span className="inline-block first-letter:uppercase">{missing}</span>
      </Tile>
    );
  }
  const mass = formatWormholeMass(jumps.reduce((sum, { massKg }) => sum + massKg, 0));
  return (
    <Tile
      title="Jumps"
      note={isJumpListCapped ? `at least ${mass}; older jumps may be missing` : `${mass} logged`}
    >
      {isJumpListCapped && 'At least '}
      {count(jumps.length, 'jump')}
    </Tile>
  );
}

/** Who made the event that began or ended the life. */
function madeBy({ events }: Trace, { eventId }: AuditTraceMoment): string {
  if (eventId === null) return 'No event of its birth was found in the log.';
  const event = events.find(({ id }) => id === eventId);
  // Only a signature ends with an event that is not its own.
  if (!event) return 'with the connection it led through';
  if (event.source === 'automation') return 'by automation';
  if (event.actor === null) return 'by a deleted pilot';
  return event.actor ? `by ${event.actor.mainName}` : 'by a hidden pilot';
}

function endNote(trace: Trace): string {
  const { subject, summary } = trace;
  if (summary.died) return madeBy(trace, summary.died);
  if (summary.status === 'lost') return 'It is gone, but no event says when.';
  if (summary.isHidden) {
    // That system can be back while a wormhole stays hidden until it is confirmed again.
    return subject.type === 'signature'
      ? 'Off the map with its system, but not removed.'
      : 'Left the map when a system at its end was removed. The connection itself was not.';
  }
  return 'still on the map';
}

/** `mass critical, EOL ~4h, rolling on`: what was last known. */
function lastState({ lanes }: AuditTraceConnection): string {
  const mass = lanes.mass.at(-1)?.value ?? null;
  const eol = lanes.eol.at(-1)?.value ?? null;
  const rolling = lanes.rolling.at(-1)?.value ?? null;
  return [
    mass !== null && `mass ${mass}`,
    eol !== null && `EOL ${eolText(eol)}`,
    rolling !== null && `rolling ${rolling ? 'on' : 'off'}`,
  ]
    .filter(Boolean)
    .join(', ');
}

function Moment({ at, tz }: { at: string; tz: Zone }) {
  const { date, time, ms } = auditClock(at, tz);
  return (
    <span title={`${date} ${time}.${ms}`} className="font-mono font-normal">
      {date} {time}
    </span>
  );
}

function Tile({
  title,
  note,
  children,
}: {
  title: string;
  note?: string | false | null;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-[1_1_170px] flex-col gap-1 rounded-lg border border-border bg-card px-3.5 py-3">
      <dt className="text-xs text-muted-foreground">{title}</dt>
      <dd className="text-sm font-semibold text-foreground">{children}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

const PERSON_LABEL = {
  automation: 'Automation',
  deleted: 'Deleted pilots',
  unknown: 'Unknown pilot',
};

function People({
  people,
  isJumpListCapped,
}: {
  people: AuditTracePerson[];
  isJumpListCapped: boolean;
}) {
  return (
    <AsideCard title="Who touched it">
      <ul className="flex flex-col gap-2">
        {people.map(({ who, mainId, mainName, changes, jumps }) => (
          <li key={mainId ?? who} className="flex justify-between gap-2.5">
            <span className={cn('min-w-0 truncate', who === 'pilot' && 'text-foreground')}>
              {who === 'pilot' ? mainName : PERSON_LABEL[who]}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {[
                changes > 0 && count(changes, 'change'),
                jumps > 0 && count(jumps, 'jump', isJumpListCapped),
              ]
                .filter(Boolean)
                .join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </AsideCard>
  );
}

function Stints({ trace: { stints, summary, now }, tz }: { trace: Trace; tz: Zone }) {
  return (
    <AsideCard title="Time on the map">
      <ol className="flex max-h-80 flex-col gap-2 overflow-y-auto">
        {stints.map(({ from, to }, i) => {
          const isCurrent = to === null && i === stints.length - 1 && summary.status === 'alive';
          const end = isCurrent ? now : to;
          return (
            <li key={i} className="flex flex-wrap justify-between gap-x-2.5">
              <span>
                {from ? <Moment at={from} tz={tz} /> : 'unknown'} to{' '}
                {isCurrent ? 'now' : to ? <Moment at={to} tz={tz} /> : 'unknown'}
              </span>
              {from && end && (
                <span className="text-muted-foreground">
                  {duration(Date.parse(end) - Date.parse(from))}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </AsideCard>
  );
}

function AsideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-lg border border-border bg-card px-4 py-3.5">
      <h2 className="font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Toggle({
  label,
  isOn,
  onChange,
}: {
  label: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={isOn}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function Badge({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'rounded border border-border px-1.5 text-[11px] leading-5 text-muted-foreground',
        className,
      )}
    >
      {children}
    </span>
  );
}
