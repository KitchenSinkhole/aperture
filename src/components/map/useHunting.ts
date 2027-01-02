'use client';

import { useEffect, useState } from 'react';

import { solarSystemsKey } from '@/lib/map/heatmap';
import type { MapHunting, MapSystemNode } from '@/types';

const REFRESH_MS = 60_000;

/**
 * The hunting around the map's k-space systems, fetched only while `enabled`:
 * at once, every minute, and when the systems on the map change. Null until the
 * first answer.
 */
export function useHunting(
  mapId: string,
  systems: MapSystemNode[],
  enabled: boolean,
): MapHunting | null {
  const url = `/api/map/${mapId}/hunting`;
  const systemsKey = solarSystemsKey(systems);
  const [hunting, setHunting] = useState<MapHunting | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        const body = (await res.json()) as { ok: boolean; hunting?: MapHunting };
        if (body.ok && body.hunting && !controller.signal.aborted) setHunting(body.hunting);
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

  // Forgotten once off, so turning it on again never starts from an old hour.
  useEffect(() => {
    if (!enabled) return;
    return () => setHunting(null);
  }, [url, enabled]);

  return hunting;
}
