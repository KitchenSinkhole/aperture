'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import { solarSystemsKey } from '@/lib/map/heatmap';
import type { EveHour, MapSystemActivity, MapSystemNode, PrimeTimeChoice } from '@/types';

/** How often the job that fills the grids runs, so a newly mapped system shows soon after it. */
const REFRESH_MS = 5 * 60_000;

/**
 * The usual week of each system on the map, fetched only while `enabled`: at
 * once, every few minutes, and when the systems on the map change. Null until
 * the first answer.
 */
export function usePrimeTime(
  mapId: string,
  systems: MapSystemNode[],
  enabled: boolean,
): MapSystemActivity[] | null {
  const url = `/api/map/${mapId}/prime-time`;
  const systemsKey = solarSystemsKey(systems);
  const [activity, setActivity] = useState<MapSystemActivity[] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        const body = (await res.json()) as { ok: boolean; systems?: MapSystemActivity[] };
        if (body.ok && body.systems && !controller.signal.aborted) setActivity(body.systems);
      } catch {
        // The last answer stays up until a fetch succeeds.
      }
    };
    void load();
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [url, systemsKey, enabled]);

  // Forgotten once off, so turning it on again never starts from another map or an old answer.
  useEffect(() => {
    if (!enabled) return;
    return () => setActivity(null);
  }, [url, enabled]);

  return activity;
}

const HOUR_MS = 3_600_000;
const CLOCK_TICK_MS = 1_000;

const currentHour = () => Math.floor(Date.now() / HOUR_MS);
const watchClock = (onChange: () => void) => {
  const id = setInterval(onChange, CLOCK_TICK_MS);
  return () => clearInterval(id);
};
const ignoreClock = () => () => {};

/** The current hour of the EVE week, which moves on with the clock while `active`. */
export function useEveHour(active = true): EveHour {
  const hour = useSyncExternalStore(active ? watchClock : ignoreClock, currentHour, currentHour);
  const now = new Date(hour * HOUR_MS);
  return { weekday: now.getUTCDay(), hour: now.getUTCHours() };
}

/**
 * The hour of the EVE week the prime time heatmap shows. It follows the clock
 * until another is chosen, and does so again each time `active` turns off.
 */
export function usePrimeTimeChoice(active: boolean): PrimeTimeChoice {
  const [chosen, setChosen] = useState<EveHour | null>(null);
  const now = useEveHour(active);

  useEffect(() => {
    if (!active) return;
    return () => setChosen(null);
  }, [active]);

  return {
    at: chosen ?? now,
    isNow: chosen === null,
    choose: setChosen,
  };
}
