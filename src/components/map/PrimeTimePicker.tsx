'use client';

import { useId } from 'react';

import { Button } from '@/components/ui/button';
import type { PrimeTimeChoice } from '@/types';

/** Sunday first, as `EveHour` numbers them. */
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Picks the hour of the EVE week the prime time heatmap shows, or follows the clock. */
export function PrimeTimePicker({ at, isNow, choose }: PrimeTimeChoice) {
  const name = useId();
  const time = `${String(at.hour).padStart(2, '0')}:00 EVE`;
  return (
    <div
      role="group"
      aria-label="Time of the week"
      className="nodrag nopan pointer-events-auto mt-2 flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium tabular-nums">
          {WEEKDAYS[at.weekday]} {time}
        </span>
        <Button
          variant={isNow ? 'secondary' : 'ghost'}
          size="xs"
          aria-pressed={isNow}
          onClick={() => choose(null)}
        >
          Now
        </Button>
      </div>
      <div role="radiogroup" aria-label="Weekday" className="grid grid-cols-7">
        {WEEKDAYS.map((weekday, i) => (
          <label
            key={weekday}
            className="text-muted-foreground hover:text-foreground has-checked:bg-secondary has-checked:text-secondary-foreground has-focus-visible:ring-ring relative cursor-pointer rounded-sm py-0.5 text-center text-[11px] has-focus-visible:ring-2"
          >
            <input
              type="radio"
              name={name}
              aria-label={weekday}
              className="sr-only"
              checked={at.weekday === i}
              onChange={() => choose({ ...at, weekday: i })}
            />
            <span aria-hidden>{weekday.slice(0, 3)}</span>
          </label>
        ))}
      </div>
      <input
        type="range"
        min={0}
        max={23}
        value={at.hour}
        aria-label="Hour"
        aria-valuetext={time}
        className="accent-foreground w-full"
        onChange={(event) => choose({ ...at, hour: Number(event.target.value) })}
      />
    </div>
  );
}
