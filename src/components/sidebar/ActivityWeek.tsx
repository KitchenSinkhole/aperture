'use client';

import { useEveHour } from '@/components/map/usePrimeTime';
import { WEEKDAYS, gridIndex } from '@/lib/map/activityGrid';
import { heatColor } from '@/lib/map/heatmap';
import { busiestHours, weeklyHeat } from '@/lib/map/primeTimeHeat';
import { cn } from '@/lib/utils';
import type { ActivityGrid, MapSystemActivity } from '@/types';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** Hours between two labels under the grid. */
const LABEL_STEP = 6;
const SPAN = 'last 90 days or so';

const LIST = new Intl.ListFormat('en-GB');
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** Seven days by 24 hours, each cell shaded by how active it usually is. */
function WeekGrid({ grid }: { grid: ActivityGrid }) {
  const now = useEveHour();
  const heat = weeklyHeat(grid);
  const nowIndex = gridIndex(now.weekday, now.hour);
  const peakIndex = heat.indexOf(Math.max(...heat));
  const peak = `${WEEKDAYS[Math.floor(peakIndex / 24)]} ${clock(peakIndex % 24)}`;
  const nowPercent = Math.round(heat[nowIndex]! * 100);

  return (
    <div
      role="img"
      aria-label={`Activity by weekday and hour, EVE time. Peak on ${peak}. Now, ${WEEKDAYS[now.weekday]} ${clock(now.hour)}, usually at ${nowPercent}% of the peak.`}
      className="text-muted-foreground grid grid-cols-[auto_repeat(24,minmax(0,1fr))] items-center gap-px text-[10px] leading-none"
    >
      {WEEKDAYS.map((weekday, day) => [
        <span key={weekday} className="pr-1">
          {weekday.slice(0, 3)}
        </span>,
        ...HOURS.map((hour) => {
          const index = gridIndex(day, hour);
          return (
            <span
              key={index}
              data-hour={index}
              data-now={index === nowIndex || undefined}
              className={cn(
                'h-2.5 rounded-[1px]',
                index === nowIndex && 'outline-foreground outline outline-1',
              )}
              style={{
                background: `color-mix(in oklab, ${heatColor('primeTime', 1)} ${Math.round(heat[index]! * 100)}%, var(--muted))`,
              }}
            />
          );
        }),
      ])}
      <span />
      {HOURS.filter((hour) => hour % LABEL_STEP === 0).map((hour) => (
        <span key={hour} className="col-span-6 pt-0.5 tabular-nums">
          {String(hour).padStart(2, '0')}
        </span>
      ))}
    </div>
  );
}

function ActivityDetails({ activity }: { activity: MapSystemActivity | null }) {
  if (!activity) return <p className="text-muted-foreground">Loading weekly activity…</p>;
  if (activity.status !== 'ready') {
    return (
      <p className="text-muted-foreground">
        {activity.status === 'notFetched'
          ? 'Weekly activity has not been fetched yet. It will show here once it has.'
          : `Too few kills in the ${SPAN} to show a usual week.`}
      </p>
    );
  }
  const { grid, corporations } = activity;
  const { from, to } = busiestHours(grid);
  return (
    <>
      <WeekGrid grid={grid} />
      <p>
        Usually busiest {clock(from)} to {clock(to)} EVE
      </p>
      <p className="text-muted-foreground wrap-break-word">
        Based on kills {corporations.length > 0 ? `by ${LIST.format(corporations)}` : 'in this system'}
        , {SPAN}
      </p>
    </>
  );
}

/** When a system is usually active, hour by hour over the EVE week, or why that is not known. */
export function ActivityWeek({ activity }: { activity: MapSystemActivity | null }) {
  return (
    <section aria-label="Usual week" className="flex flex-col gap-1.5">
      <h3 className="font-medium">Usual week</h3>
      <ActivityDetails activity={activity} />
    </section>
  );
}
