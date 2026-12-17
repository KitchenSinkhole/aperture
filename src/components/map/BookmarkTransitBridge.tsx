'use client';

import { useEffect, useState } from 'react';
import { BUFFER_TTL_MS, resolveTransit } from '@/lib/map/transitResolve';
import { hopsFromHome } from '@/lib/map/subchainGraph';
import type { MapConnectionEdge, MapSystemNode } from '@/types';
import { useTraversals, type Traversal } from './MapPresenceContext';

/** The transit a displayed bookmark pair is frozen against — everything but the live-refreshed bound signatures. */
export type BookmarkTransit = {
  here: MapSystemNode;
  cameFrom: MapSystemNode;
  connection: MapConnectionEdge;
  connections: MapConnectionEdge[];
  hopsFromHome: ReadonlyMap<string, number>;
  homeMapSystemId: string | null;
};

/** A viewer jump waiting for its folded systems/connection to reach client state. */
type PendingJump = {
  characterId: number;
  fromSystemId: number;
  toSystemId: number;
  /** `performance.now()` when the jump was observed; the entry is forgotten after `BUFFER_TTL_MS`. */
  at: number;
};

/**
 * Tracks the wormhole the viewer's own pilots have most recently transited.
 *
 * Returns the frozen transit context plus the traversal handler that feeds it.
 * The handler must be wired to `useTraversals` by a component mounted inside
 * `MapPresenceProvider` (`BookmarkTransitBridge`), while this hook itself is
 * called by an always-mounted owner, so no jump is missed while the panel that
 * displays the result is tabbed away or hidden.
 */
export function useBookmarkTransit(args: {
  systems: MapSystemNode[];
  connections: MapConnectionEdge[];
  homeMapSystemId: string | null;
  viewerCharacters: { id: number; name: string }[];
}): { transit: BookmarkTransit | null; onTraversal: (t: Traversal) => void } {
  const { systems, connections, homeMapSystemId, viewerCharacters } = args;
  // At most one entry per pilot: each of the viewer's pilots can be mid-jump
  // at once, so one pilot's gate hop must not discard another's buffered jump.
  const [pending, setPending] = useState<PendingJump[]>([]);
  // `at` is when the captured jump was observed, so a buffered jump that
  // resolves late never replaces a transit made after it.
  const [held, setHeld] = useState<{ transit: BookmarkTransit; at: number } | null>(null);

  const capture = (
    here: MapSystemNode,
    cameFrom: MapSystemNode,
    connection: MapConnectionEdge,
    liveConnections: MapConnectionEdge[],
  ): BookmarkTransit => ({
    here,
    cameFrom,
    connection,
    connections: liveConnections,
    hopsFromHome: hopsFromHome({ systems, connections: liveConnections, homeId: homeMapSystemId }),
    homeMapSystemId,
  });

  // `useTraversals` invokes only the latest registered callback, so this closure
  // reads last-committed props without a ref of its own.
  const onTraversal = (t: Traversal) => {
    if (!viewerCharacters.some((c) => c.id === t.characterId)) return; // only the viewer's own pilots

    const resolved = resolveTransit(
      { fromSystemId: t.fromSystemId, toSystemId: t.toSystemId },
      systems,
      connections,
    );
    // Monotonic, so a wall-clock step can't stretch or shrink the buffer TTL.
    const at = performance.now();
    // A pilot's fresh jump supersedes only that pilot's earlier buffered one;
    // other pilots' entries are left alone. Functional update, since several
    // pilots' jumps can land in the same tick.
    setPending((prev) => {
      const others = prev.filter((p) => p.characterId !== t.characterId);
      if (resolved.kind !== 'pending') return others.length === prev.length ? prev : others;
      return [
        ...others,
        { characterId: t.characterId, fromSystemId: t.fromSystemId, toSystemId: t.toSystemId, at },
      ];
    });
    if (resolved.kind === 'resolved') {
      setHeld({
        transit: capture(resolved.here, resolved.cameFrom, resolved.connection, connections),
        at,
      });
    }
  };

  // Retries a buffered jump against the live render props — the traversal can
  // arrive before the `connection.create` it was broadcast after has folded into
  // client state. Adjusts state directly during render (React's documented
  // pattern for deriving state from props) rather than in an effect, so a
  // resolving jump promotes in the same render pass instead of an extra
  // cascading one; removing every entry that resolved or dropped means the next
  // render finds only still-waiting jumps, so it cannot loop.
  if (pending.length > 0) {
    const waiting: PendingJump[] = [];
    let latest: { transit: BookmarkTransit; at: number } | null = null;
    for (const p of pending) {
      const resolved = resolveTransit(
        { fromSystemId: p.fromSystemId, toSystemId: p.toSystemId },
        systems,
        connections,
      );
      if (resolved.kind === 'pending') {
        waiting.push(p);
      } else if (resolved.kind === 'resolved' && (!latest || p.at > latest.at)) {
        latest = {
          transit: capture(resolved.here, resolved.cameFrom, resolved.connection, connections),
          at: p.at,
        };
      }
    }
    if (latest && (!held || latest.at > held.at)) setHeld(latest);
    if (waiting.length !== pending.length) setPending(waiting);
  }

  // Forgets a jump whose fold never arrives within `BUFFER_TTL_MS` — bounds the
  // wait so a very late `connection.create` can't surface names for a long-past
  // transit. A jump that resolves (or drops) before the timer fires has already
  // left `pending` via the render-time check above, so this timer only ever
  // fires for one that's still genuinely stuck. It fires at the soonest expiry
  // and re-arms as the buffer changes. A timer that fires before that expiry
  // re-arms for the remainder instead of expiring nothing: with `pending`
  // unchanged the effect would never run again, stranding the entry.
  useEffect(() => {
    if (pending.length === 0) return;
    const soonest = Math.min(...pending.map((p) => p.at)) + BUFFER_TTL_MS;
    const check = () => {
      const now = performance.now();
      if (soonest > now) {
        timer = setTimeout(check, soonest - now);
        return;
      }
      // Same expression and same `now` as the test above, so float rounding
      // can't call an entry expired there and live here.
      setPending((prev) => {
        const next = prev.filter((p) => p.at + BUFFER_TTL_MS > now);
        return next.length === prev.length ? prev : next;
      });
    };
    let timer = setTimeout(check, Math.max(0, soonest - performance.now()));
    return () => clearTimeout(timer);
  }, [pending]);

  return { transit: held?.transit ?? null, onTraversal };
}

/**
 * Subscribes `useBookmarkTransit`'s handler to pilot jumps. Renders nothing;
 * exists so the subscription sits inside `MapPresenceProvider` while the state
 * it feeds lives in the always-mounted owner above it.
 */
export function BookmarkTransitBridge({
  onTraversal,
}: {
  onTraversal: (t: Traversal) => void;
}) {
  useTraversals(onTraversal);
  return null;
}
