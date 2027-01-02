import 'server-only';
import { and, eq, gt, gte, inArray, lte, max } from 'drizzle-orm';
import { db } from '@/db/client';
import { apMapSystem, apSystemStats, universeSystem } from '@/db/schema';
import { bfs, loadGateGraph } from '@/lib/map/gateGraph';
import type { HuntingTarget, MapHunting, MapSystemHunting } from '@/types';

const HOUR_MS = 60 * 60_000;
const RECHECK_MS = 60_000;

/** NPC kills further than this from an exit count for nothing. */
export const HUNTING_MAX_JUMPS = 5;

/** NPC kills of an hour that began longer ago than this give no scores. */
export const HUNTING_STALE_MS = 3 * HOUR_MS;

/** How many of its best targets each system is answered with. */
export const HUNTING_TARGETS = 3;

/** The systems with NPC kills in one hour, by EVE system id. */
export type HourlyNpcKills = ReadonlyMap<
  number,
  { systemName: string; security: string | null; npcKills: number }
>;

/** Falls in equal steps from 1 in the exit itself to 0 one jump past the limit. */
const weight = (jumps: number) => 1 - jumps / (HUNTING_MAX_JUMPS + 1);

/**
 * Scores one exit by the NPC kills within `HUNTING_MAX_JUMPS` gate jumps of it,
 * itself included. Highsec is travelled through but never counted: the mission
 * running there is not huntable.
 */
export function scoreHunting(
  systemId: number,
  adjacency: Map<number, number[]>,
  npcKills: HourlyNpcKills,
): MapSystemHunting {
  const targets: HuntingTarget[] = [];
  for (const [id, jumps] of bfs(adjacency, systemId, HUNTING_MAX_JUMPS)) {
    const found = npcKills.get(id);
    if (!found || found.security === 'H') continue;
    targets.push({
      systemId: id,
      systemName: found.systemName,
      jumps,
      npcKills: found.npcKills,
      score: found.npcKills * weight(jumps),
    });
  }
  targets.sort((a, b) => b.score - a.score || a.jumps - b.jumps || a.systemId - b.systemId);
  return {
    systemId,
    score: targets.reduce((total, t) => total + t.score, 0),
    targets: targets.slice(0, HUNTING_TARGETS),
  };
}

type Snapshot = {
  hourMs: number;
  adjacency: Map<number, number[]>;
  npcKills: HourlyNpcKills;
};

let snapshot: Snapshot | null = null;
let checkedAt: number | null = null;
let refreshing: Promise<Snapshot | null> | null = null;

/** Test seam: forgets the hour kept in process. */
export function resetHuntingSnapshot(): void {
  snapshot = null;
  checkedAt = null;
  refreshing = null;
}

/**
 * The newest hour known, whatever its age. The database is asked for a newer one
 * only once the next hour has begun, at most once a minute.
 */
async function currentSnapshot(now: number): Promise<Snapshot | null> {
  if (snapshot && now < snapshot.hourMs + HOUR_MS) return snapshot;
  if (checkedAt !== null && now - checkedAt < RECHECK_MS) return snapshot;
  refreshing ??= refresh(now).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function refresh(now: number): Promise<Snapshot | null> {
  const [newest] = await db
    .select({ hour: max(apSystemStats.hourBucket) })
    .from(apSystemStats)
    .where(
      and(
        gte(apSystemStats.hourBucket, new Date(now - HUNTING_STALE_MS)),
        lte(apSystemStats.hourBucket, new Date(now)),
      ),
    );
  const hour = newest?.hour;
  if (hour && hour.getTime() !== snapshot?.hourMs) {
    const [adjacency, rows] = await Promise.all([
      loadGateGraph(),
      db
        .select({
          systemId: apSystemStats.systemId,
          systemName: universeSystem.name,
          security: universeSystem.security,
          npcKills: apSystemStats.factionKills,
        })
        .from(apSystemStats)
        .innerJoin(universeSystem, eq(universeSystem.id, apSystemStats.systemId))
        .where(and(eq(apSystemStats.hourBucket, hour), gt(apSystemStats.factionKills, 0))),
    ]);
    snapshot = {
      hourMs: hour.getTime(),
      adjacency,
      npcKills: new Map(rows.map(({ systemId, ...found }) => [systemId, found])),
    };
  }
  checkedAt = now;
  return snapshot;
}

/**
 * The hunting around each visible k-space system on the map, in the newest hour
 * of `ap_system_stats`. J-space and Pochven have no hourly data and are left out.
 */
export async function huntingOnMap(mapId: bigint, now = Date.now()): Promise<MapHunting> {
  const current = await currentSnapshot(now);
  if (!current || now - current.hourMs > HUNTING_STALE_MS) return { hour: null, systems: [] };
  const exits = await db
    .select({ systemId: apMapSystem.systemId })
    .from(apMapSystem)
    .innerJoin(universeSystem, eq(universeSystem.id, apMapSystem.systemId))
    .where(
      and(
        eq(apMapSystem.mapId, mapId),
        eq(apMapSystem.visible, true),
        inArray(universeSystem.security, ['H', 'L', '0.0']),
      ),
    );
  return {
    hour: new Date(current.hourMs).toISOString(),
    systems: exits.map((e) => scoreHunting(e.systemId, current.adjacency, current.npcKills)),
  };
}
