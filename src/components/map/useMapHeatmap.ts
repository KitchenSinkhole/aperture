'use client';

import { useSyncExternalStore } from 'react';

import { DEFAULT_HEAT_STRENGTH, HEATMAPS } from '@/lib/map/heatmap';
import type { MapHeatmap } from '@/types';

/** One browser-remembered setting, shared by every caller in the tab. */
function persisted<T extends string | number>(
  key: string,
  fallback: T,
  parse: (stored: string) => T | null,
) {
  const listeners = new Set<() => void>();
  // Holds the setting when storage refuses the write.
  let unsaved: T | null = null;

  const read = (): T => {
    if (unsaved !== null) return unsaved;
    try {
      const stored = localStorage.getItem(key);
      return (stored === null ? null : parse(stored)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  // The server render and first hydration pass see the default, so markup matches.
  const readOnServer = () => fallback;
  const subscribe = (onChange: () => void) => {
    listeners.add(onChange);
    return () => void listeners.delete(onChange);
  };
  const write = (value: T) => {
    try {
      localStorage.setItem(key, String(value));
      unsaved = null;
    } catch {
      unsaved = value;
    }
    for (const cb of listeners) cb();
  };

  return function usePersisted(): [T, (value: T) => void] {
    return [useSyncExternalStore(subscribe, read, readOnServer), write];
  };
}

/** The viewer's chosen heatmap, remembered in this browser across all maps. */
export const useMapHeatmap = persisted<MapHeatmap>('aperture:map:heatmap', 'off', (stored) =>
  Object.hasOwn(HEATMAPS, stored) ? (stored as MapHeatmap) : null,
);

/** The viewer's heatmap opacity setting, from 0 (invisible) to 1 (opaque). */
export const useHeatmapStrength = persisted<number>(
  'aperture:map:heatmap-opacity',
  DEFAULT_HEAT_STRENGTH,
  (stored) => {
    const value = Number(stored);
    return stored.trim() !== '' && value >= 0 && value <= 1 ? value : null;
  },
);
