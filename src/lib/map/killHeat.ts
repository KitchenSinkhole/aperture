import type { MapSystemNode, RecentMapKill } from '@/types';

// Pure scoring for the kill heatmaps.

/** How far back a kill still counts. */
export const KILL_HEAT_WINDOW_MS = 60 * 60_000;
/** The kill count at which a system's heat is at its strongest. */
export const KILL_HEAT_PEAK = 10;
/** Heat of a single kill: enough for a zone to show around the system's card. */
const KILL_HEAT_MIN = 0.25;

/**
 * Heat per `ap_map_system.id` from the kills in its solar system within the
 * window ending at `nowMs`; systems with none are absent.
 */
export function computeKillHeat(
  systems: MapSystemNode[],
  kills: RecentMapKill[],
  nowMs: number,
): Map<string, number> {
  const counts = new Map<number, number>();
  for (const kill of kills) {
    if (nowMs - Date.parse(kill.killedAt) > KILL_HEAT_WINDOW_MS) continue;
    counts.set(kill.systemId, (counts.get(kill.systemId) ?? 0) + 1);
  }
  const heat = new Map<string, number>();
  for (const system of systems) {
    const count = counts.get(system.systemId);
    if (!count) continue;
    const t = (Math.min(count, KILL_HEAT_PEAK) - 1) / (KILL_HEAT_PEAK - 1);
    heat.set(system.id, KILL_HEAT_MIN + t * (1 - KILL_HEAT_MIN));
  }
  return heat;
}

/** How far back a system's newest kill still shows. */
export const LATEST_KILL_WINDOW_MS = 6 * 60 * 60_000;
/** Heat at the far end of the window: enough for a faint zone around the system's card. */
const LATEST_KILL_MIN = 0.15;

/**
 * Heat for a kill of a given age: 1 up to a minute old, then falling fast and
 * levelling out towards the end of the window, so only fresh kills burn bright.
 */
export function latestKillHeat(ageMs: number): number {
  const minutes = Math.max(1, ageMs / 60_000);
  const freshness = 1 - Math.log(minutes) / Math.log(LATEST_KILL_WINDOW_MS / 60_000);
  return LATEST_KILL_MIN + (1 - LATEST_KILL_MIN) * Math.max(0, freshness) ** 2;
}

/**
 * Heat per `ap_map_system.id` from the age of the newest kill in its solar
 * system; systems with none inside the window ending at `nowMs` are absent.
 */
export function computeLatestKillHeat(
  systems: MapSystemNode[],
  kills: RecentMapKill[],
  nowMs: number,
): Map<string, number> {
  const newest = new Map<number, number>();
  for (const kill of kills) {
    const at = Date.parse(kill.killedAt);
    if (nowMs - at > LATEST_KILL_WINDOW_MS) continue;
    newest.set(kill.systemId, Math.max(at, newest.get(kill.systemId) ?? at));
  }
  const heat = new Map<string, number>();
  for (const system of systems) {
    const at = newest.get(system.systemId);
    if (at !== undefined) heat.set(system.id, latestKillHeat(nowMs - at));
  }
  return heat;
}
