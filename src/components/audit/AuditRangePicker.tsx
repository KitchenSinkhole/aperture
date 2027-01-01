'use client';

import { useId, useState, type FormEvent } from 'react';
import { CalendarClock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { auditClock, auditInstant, auditSpanAround, parseAuditMoment } from '@/lib/map/auditTime';
import type { AuditSpan, AuditView } from '@/types';

type Zone = AuditView['tz'];

/** Half-widths of a range around a moment, in minutes. */
const HALF_WIDTHS = [1, 5, 15, 30, 60];
const DEFAULT_HALF_WIDTH = 5;

export interface AuditRangePickerProps {
  tz: Zone;
  /** The range to start from, or null while its ends are not known. */
  span: AuditSpan | null;
  /** Whether the view's range was set here, which marks the button. */
  isOn: boolean;
  onChangeZone: (tz: Zone) => void;
  onPick: (span: AuditSpan) => void;
}

export function AuditRangePicker({ isOn, onPick, ...form }: AuditRangePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger render={<Button variant={isOn ? 'default' : 'outline'} size="xs" />}>
        <CalendarClock />
        Custom
      </PopoverTrigger>
      <PopoverContent aria-label="Time range" className="w-[340px] max-w-[calc(100vw-1rem)]">
        <PickerForms
          {...form}
          onPick={(span) => {
            setIsOpen(false);
            onPick(span);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * What the fields show is kept with the instant it stands for, because a local time that
 * comes twice does not say which one is meant.
 */
type Moment = { text: string; iso: string | null };
type End = { date: string; time: string; iso: string | null };

const SIDES = {
  // The fields go down to the second. The whole last second belongs to the range, and a
  // local time that comes twice counts both times.
  from: { label: 'From', ms: '000', pick: 'first' },
  to: { label: 'To', ms: '999', pick: 'last' },
} as const;
type Side = keyof typeof SIDES;

function endAt(iso: string, tz: Zone): End {
  const { date, time } = auditClock(iso, tz);
  return { date, time, iso };
}

function typedEnd(side: Side, date: string, time: string, tz: Zone): End {
  const { ms, pick } = SIDES[side];
  return { date, time, iso: auditInstant({ date, time, ms }, tz, pick) };
}

/** The same instant in another zone. Text that names none stays as typed. */
function endIn(next: Zone, side: Side, { date, time, iso }: End): End {
  return iso ? endAt(iso, next) : typedEnd(side, date, time, next);
}

function momentIn(next: Zone, { text, iso }: Moment): Moment {
  const reread = parseAuditMoment(text, next);
  // Text that names its own zone means the same in both.
  if (iso === null || iso === reread) return { text, iso: reread };
  const { date, time, ms } = auditClock(iso, next);
  return { text: `${date} ${time}${ms === '000' ? '' : `.${ms}`}`, iso };
}

function PickerForms({
  tz,
  span,
  onChangeZone,
  onPick,
}: Pick<AuditRangePickerProps, 'tz' | 'span' | 'onChangeZone' | 'onPick'>) {
  const id = useId();
  // An end keeps its instant, so one that is not edited is applied to the millisecond.
  const [ends, setEnds] = useState<Record<Side, End>>(() => ({
    from: span ? endAt(span.from, tz) : { date: '', time: '', iso: null },
    to: span ? endAt(span.to, tz) : { date: '', time: '', iso: null },
  }));
  const [moment, setMoment] = useState<Moment>({ text: '', iso: null });
  const [halfWidth, setHalfWidth] = useState(DEFAULT_HALF_WIDTH);
  const [problem, setProblem] = useState<{ form: 'range' | 'moment'; text: string } | null>(null);

  // The zone also changes outside the picker, as when the browser goes back.
  const [shownIn, setShownIn] = useState(tz);
  if (shownIn !== tz) {
    setShownIn(tz);
    setEnds({ from: endIn(tz, 'from', ends.from), to: endIn(tz, 'to', ends.to) });
    setMoment(momentIn(tz, moment));
    setProblem(null);
  }

  const editEnd = (side: Side, change: { date?: string; time?: string }) => {
    setProblem(null);
    setEnds((current) => {
      const { date, time } = { ...current[side], ...change };
      return { ...current, [side]: typedEnd(side, date, time, tz) };
    });
  };

  const applyRange = (event: FormEvent) => {
    event.preventDefault();
    const { from, to } = ends;
    const unread = !from.iso ? 'from' : !to.iso ? 'to' : null;
    if (unread) {
      setProblem({
        form: 'range',
        text: `"${SIDES[unread].label}" is not a time this zone has. Use the form 2026-12-31 and 20:06:41.`,
      });
    } else if (from.iso! > to.iso!) {
      setProblem({ form: 'range', text: 'The range ends before it starts.' });
    } else {
      onPick({ from: from.iso!, to: to.iso! });
    }
  };

  const applyMoment = (event: FormEvent) => {
    event.preventDefault();
    if (moment.iso) onPick(auditSpanAround(moment.iso, halfWidth));
    else setProblem({ form: 'moment', text: 'No date and time found. Try 2026-12-31 20:06:41.' });
  };

  const problemIn = (form: 'range' | 'moment') => (
    <p id={`${id}-${form}-problem`} role="alert" className="text-xs text-destructive empty:hidden">
      {problem?.form === form && problem.text}
    </p>
  );

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={applyRange} className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-foreground">Custom range</h2>
          <AuditZoneSwitch tz={tz} onChange={onChangeZone} />
        </div>
        {(['from', 'to'] as const).map((side) => (
          <div key={side} className="grid grid-cols-[36px_minmax(0,1.2fr)_minmax(0,1fr)] gap-2">
            <label htmlFor={`${id}-${side}`} className="self-center text-xs text-muted-foreground">
              {SIDES[side].label}
            </label>
            <Input
              id={`${id}-${side}`}
              aria-label={`${SIDES[side].label} date`}
              aria-describedby={`${id}-range-problem`}
              autoComplete="off"
              placeholder="YYYY-MM-DD"
              className="font-mono text-xs"
              value={ends[side].date}
              onChange={(event) => editEnd(side, { date: event.target.value })}
            />
            <Input
              aria-label={`${SIDES[side].label} time`}
              aria-describedby={`${id}-range-problem`}
              autoComplete="off"
              placeholder="HH:MM:SS"
              className="font-mono text-xs"
              value={ends[side].time}
              onChange={(event) => editEnd(side, { time: event.target.value })}
            />
          </div>
        ))}
        {problemIn('range')}
        <Button type="submit" size="sm" className="self-end">
          Apply range
        </Button>
      </form>

      <form onSubmit={applyMoment} className="flex flex-col gap-2 border-t border-border pt-3">
        <h2 className="font-semibold text-foreground">Around a moment</h2>
        <div className="grid grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] gap-2">
          <Input
            aria-label="Moment"
            aria-describedby={`${id}-moment-problem`}
            autoComplete="off"
            placeholder="2026-12-31 20:06:41"
            className="font-mono text-xs"
            value={moment.text}
            onChange={(event) => {
              setProblem(null);
              const text = event.target.value;
              setMoment({ text, iso: parseAuditMoment(text, tz) });
            }}
          />
          <select
            aria-label="Minutes before and after"
            className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-xs"
            value={halfWidth}
            onChange={(event) => setHalfWidth(Number(event.target.value))}
          >
            {HALF_WIDTHS.map((minutes) => (
              <option key={minutes} value={minutes}>
                ± {minutes} min
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted-foreground">
          Paste a timestamp from a killmail, Discord or a log line. A date with dots, as the game
          writes it, is read as EVE time.
        </p>
        {problemIn('moment')}
        <Button type="submit" size="sm" className="self-end">
          Show this moment
        </Button>
      </form>
    </div>
  );
}

export function AuditZoneSwitch({ tz, onChange }: { tz: Zone; onChange: (tz: Zone) => void }) {
  return (
    <div role="group" aria-label="Time zone" className="flex gap-1">
      {(['eve', 'local'] as const).map((zone) => (
        <Button
          key={zone}
          variant={tz === zone ? 'default' : 'outline'}
          size="sm"
          aria-pressed={tz === zone}
          onClick={() => onChange(zone)}
        >
          {zone === 'eve' ? 'EVE time' : 'Local'}
        </Button>
      ))}
    </div>
  );
}
