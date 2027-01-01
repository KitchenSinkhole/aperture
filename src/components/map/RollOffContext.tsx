'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { MapConnectionEdge, MapSystemNode } from '@/lib/map/loadMap';
import { computeRollOff } from '@/lib/map/subchainGraph';
import { usePresenceForMap } from './MapPresenceContext';

// What the connections marked as rolling would cut off from Home, worked out on
// the client from the live map. Consumers read it through `useSyncExternalStore`
// rather than plain context so that marking a hole re-renders only the nodes
// whose own mark changed.

type RollOff = {
  /** `ap_map_system.id`s lost once every rolling connection is gone. */
  cutOff: ReadonlySet<string>;
  /** Per rolling connection, the EVE solar-system ids lost with that one alone gone. */
  lostByConnection: ReadonlyMap<string, ReadonlySet<number>>;
  hasHome: boolean;
  pilotsHidden: boolean;
};

const EMPTY: RollOff = {
  cutOff: new Set(),
  lostByConnection: new Map(),
  hasHome: false,
  pilotsHidden: true,
};

class RollOffStore {
  private subs = new Set<() => void>();

  constructor(private current: RollOff) {}

  get = (): RollOff => this.current;

  set(next: RollOff): void {
    if (next === this.current) return;
    this.current = next;
    for (const sub of this.subs) sub();
  }

  subscribe = (sub: () => void): (() => void) => {
    this.subs.add(sub);
    return () => {
      this.subs.delete(sub);
    };
  };
}

const RollOffContext = createContext<RollOffStore | null>(null);

const noSubscription = () => () => {};

export function RollOffProvider({
  systems,
  connections,
  homeMapSystemId,
  pilotsHidden,
  children,
}: {
  systems: readonly MapSystemNode[];
  connections: readonly MapConnectionEdge[];
  homeMapSystemId: string | null;
  pilotsHidden: boolean;
  children: ReactNode;
}) {
  const rollOff = useMemo<RollOff>(() => {
    const { cutOff, byConnection } = computeRollOff({
      systems,
      connections,
      homeId: homeMapSystemId,
    });
    const eveIds = new Map(systems.map((s) => [s.id, s.systemId]));
    return {
      cutOff,
      lostByConnection: new Map(
        [...byConnection].map(([id, lost]) => [id, new Set([...lost].map((s) => eveIds.get(s)!))]),
      ),
      hasHome: homeMapSystemId !== null && eveIds.has(homeMapSystemId),
      pilotsHidden,
    };
  }, [systems, connections, homeMapSystemId, pilotsHidden]);

  const [store] = useState(() => new RollOffStore(rollOff));
  useEffect(() => store.set(rollOff), [store, rollOff]);

  return <RollOffContext.Provider value={store}>{children}</RollOffContext.Provider>;
}

/** Whether rolling would cut this system off from Home. Re-renders only when that flips. */
export function useIsRollingOff(mapSystemId: string): boolean {
  const store = useContext(RollOffContext);
  const getSnapshot = useCallback(
    () => store?.get().cutOff.has(mapSystemId) ?? false,
    [store, mapSystemId],
  );
  return useSyncExternalStore(store?.subscribe ?? noSubscription, getSnapshot, () => false);
}

export type RollOffStake = {
  /** False when the map has no Home, so nothing can be worked out. */
  hasHome: boolean;
  /** Systems this connection alone would cut off. */
  systems: number;
  /** Visible pilots in those systems; null while the viewer may not see pilots. */
  pilots: number | null;
};

/**
 * What one rolling connection puts at stake. Subscribes to the whole map's
 * presence, so call it from something mounted only while it is being read.
 */
export function useRollOffStake(connectionId: string): RollOffStake {
  const store = useContext(RollOffContext);
  const getSnapshot = useCallback(() => store?.get() ?? EMPTY, [store]);
  const { lostByConnection, hasHome, pilotsHidden } = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    getSnapshot,
    () => EMPTY,
  );
  const presence = usePresenceForMap();
  const lost = lostByConnection.get(connectionId);
  return {
    hasHome,
    systems: lost?.size ?? 0,
    pilots: pilotsHidden ? null : presence.filter((p) => lost?.has(p.systemId)).length,
  };
}
