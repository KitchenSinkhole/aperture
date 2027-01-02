import type { CampPick, MapCamp, MapGang, MapSystemNode } from '@/types';
import { GANG_WINDOW_MS } from './gangs';

// Pure scoring for the danger heatmap.

/** The number of pilots at which a fresh gang's heat is at its strongest. */
export const DANGER_PEAK_PILOTS = 15;
/** Heat of a lone pilot who just killed. */
const SOLO_HEAT = 0.3;
/**
 * The share of its heat a gang keeps at the far end of the window: enough for a
 * lone pilot's zone to show around the system's card, and for the largest gangs
 * to stay above any lone pilot for as long as they show.
 */
const OLDEST_SHARE = 0.5;

/** Heat in (0, 1] for a gang of that size whose last kill is that old. */
export function gangHeat(pilots: number, ageMs: number): number {
  const size = Math.min(1, Math.log(pilots) / Math.log(DANGER_PEAK_PILOTS));
  const freshness = 1 - Math.min(1, Math.max(0, ageMs / GANG_WINDOW_MS));
  return (SOLO_HEAT + size * (1 - SOLO_HEAT)) * (OLDEST_SHARE + freshness * (1 - OLDEST_SHARE));
}

/** The highest `score` among each system's gangs, per `ap_map_system.id`; gangs scoring null are ignored. */
function highestPerSystem(
  systems: MapSystemNode[],
  gangs: MapGang[],
  score: (gang: MapGang) => number | null,
): Map<string, number> {
  const highest = new Map<number, number>();
  for (const gang of gangs) {
    const value = score(gang);
    if (value === null) continue;
    highest.set(gang.systemId, Math.max(value, highest.get(gang.systemId) ?? value));
  }
  const byNode = new Map<string, number>();
  for (const system of systems) {
    const value = highest.get(system.systemId);
    if (value !== undefined) byNode.set(system.id, value);
  }
  return byNode;
}

/**
 * Heat per `ap_map_system.id` from the hottest gang in its solar system; systems
 * with no gang that killed inside the window ending at `nowMs` are absent.
 */
export function computeDangerHeat(
  systems: MapSystemNode[],
  gangs: MapGang[],
  nowMs: number,
): Map<string, number> {
  return highestPerSystem(systems, gangs, (gang) => {
    const ageMs = nowMs - Date.parse(gang.lastAt);
    return ageMs > GANG_WINDOW_MS ? null : gangHeat(gang.pilots, ageMs);
  });
}

/** How long after its last kill on a gate a gang still looks like a camp. */
export const CAMP_MAX_AGE_MS = 30 * 60_000;

/** A gang's camps that still look like one at `nowMs`. A guess: a long fight on a gate looks the same. */
const currentCamps = (gang: MapGang, nowMs: number): MapCamp[] =>
  gang.camps.filter((camp) => nowMs - Date.parse(camp.lastAt) <= CAMP_MAX_AGE_MS);

/**
 * Pilots in the possible camp of each system that has one, per
 * `ap_map_system.id`; the largest where there are several.
 */
export function findPossibleCamps(
  systems: MapSystemNode[],
  gangs: MapGang[],
  nowMs: number,
): Map<string, number> {
  return highestPerSystem(systems, gangs, (gang) => {
    const pilots = currentCamps(gang, nowMs).map((camp) => camp.pilots);
    return pilots.length === 0 ? null : Math.max(...pilots);
  });
}

/** How many camps are named for a whole map. */
export const CAMP_PICKS = 5;

/** The largest possible camps on the map, each gate on its own; of equal ones the latest to kill first. */
export function pickCamps(systems: MapSystemNode[], gangs: MapGang[], nowMs: number): CampPick[] {
  const names = new Map(systems.map((s) => [s.systemId, s.alias?.trim() || s.name]));
  return gangs
    .flatMap((gang) => {
      const systemName = names.get(gang.systemId);
      if (systemName === undefined) return [];
      return currentCamps(gang, nowMs).map((camp) => ({ ...camp, systemName }));
    })
    .sort((a, b) => b.pilots - a.pilots || b.lastAt.localeCompare(a.lastAt))
    .slice(0, CAMP_PICKS)
    .map(({ systemName, gate, pilots }) => ({ systemName, gate, pilots }));
}
