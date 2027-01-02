'use client';

import { useMemo, useSyncExternalStore } from 'react';

import { solarSystemsKey } from '@/lib/map/heatmap';
import type { MapDanger, MapSystemNode } from '@/types';
import { useRecentKills } from './useRecentKills';

const MINUTE_MS = 60_000;
const CLOCK_TICK_MS = 1_000;

const currentMinute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;
const watchClock = (onChange: () => void) => {
  const id = setInterval(onChange, CLOCK_TICK_MS);
  return () => clearInterval(id);
};
const ignoreClock = () => () => {};

/**
 * The gangs about on the map and the minute to weigh them against, fetched and
 * kept current only while `enabled`. The heatmap's labels and its key both read
 * this one answer, so they always agree.
 */
export function useDanger(mapId: string, systems: MapSystemNode[], enabled: boolean): MapDanger {
  const gangs = useRecentKills(mapId, 'gangs', solarSystemsKey(systems), enabled);
  const nowMs = useSyncExternalStore(
    enabled ? watchClock : ignoreClock,
    currentMinute,
    currentMinute,
  );
  return useMemo(() => ({ gangs, nowMs }), [gangs, nowMs]);
}
