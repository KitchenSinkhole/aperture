'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { systemNotificationLoadSchema, type Envelope } from '@/lib/realtime/protocol';
import { useRealtimeEvents } from '@/lib/realtime/useRealtime';
import type { MapKillRows, MapKillView } from '@/types';

const REFRESH_MS = 60_000;
// Gathers a burst of kill notifications into one refetch.
const NOTIFY_DELAY_MS = 10_000;

const NONE: never[] = [];

/**
 * One view of the recent kills in the map's systems, refetched every minute,
 * shortly after a live kill, and when `systemsKey` changes. Empty while not
 * `enabled`, when nothing is fetched either.
 */
export function useRecentKills<V extends MapKillView>(
  mapId: string,
  view: V,
  systemsKey: string,
  enabled = true,
): MapKillRows[V][] {
  const url = `/api/map/${mapId}/recent-kills?view=${view}`;
  const [loaded, setLoaded] = useState<{ url: string; kills: MapKillRows[V][] } | null>(null);
  const [version, setVersion] = useState(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setVersion((v) => v + 1), REFRESH_MS);
    return () => {
      clearInterval(id);
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
    };
  }, [enabled]);

  useRealtimeEvents(
    useCallback(
      (envelope: Envelope) => {
        if (!enabled || envelope.task !== 'systemNotification' || pending.current) return;
        const load = systemNotificationLoadSchema.safeParse(envelope.load);
        if (!load.success || load.data.kind !== 'killmail') return;
        if (load.data.mapId !== Number(mapId)) return;
        pending.current = setTimeout(() => {
          pending.current = null;
          setVersion((v) => v + 1);
        }, NOTIFY_DELAY_MS);
      },
      [mapId, enabled],
    ),
  );

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(url, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const body = (await res.json()) as { ok: boolean; kills?: MapKillRows[V][] };
        if (body.ok && body.kills && !controller.signal.aborted) {
          setLoaded({ url, kills: body.kills });
        }
      } catch {
        // The last answer stays up until a fetch succeeds.
      }
    })();
    return () => controller.abort();
  }, [url, systemsKey, version, enabled]);

  // Forgotten once off, so turning it on again never starts from old kills.
  useEffect(() => {
    if (!enabled) return;
    return () => setLoaded(null);
  }, [enabled]);

  return loaded?.url === url ? loaded.kills : NONE;
}
