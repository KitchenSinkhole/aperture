import type { HuntingPick, MapSystemHunting, MapSystemNode } from '@/types';

// Pure scoring for the hunting grounds heatmap.

/**
 * The hunting score at which an exit's heat is at its strongest: about the 90th
 * percentile over every k-space system with a gate, across 23 hours of data.
 */
export const HUNTING_HEAT_PEAK = 1_400;
/** Heat at the bottom of the scale: enough for a faint zone around the system's card. */
const HUNTING_HEAT_MIN = 0.15;

/**
 * Heat per `ap_map_system.id` from the hunting around its solar system; systems
 * with nothing to hunt nearby are absent. Scaled by the square root of the
 * score, because half of all exits score under an eighth of the peak.
 */
export function computeHuntingHeat(
  systems: MapSystemNode[],
  hunting: MapSystemHunting[],
): Map<string, number> {
  const scores = new Map(hunting.map((h) => [h.systemId, h.score]));
  const heat = new Map<string, number>();
  for (const system of systems) {
    const score = scores.get(system.systemId) ?? 0;
    if (score <= 0) continue;
    const t = Math.sqrt(Math.min(1, score / HUNTING_HEAT_PEAK));
    heat.set(system.id, HUNTING_HEAT_MIN + t * (1 - HUNTING_HEAT_MIN));
  }
  return heat;
}

/** How many targets are picked for a whole map. */
export const HUNTING_PICKS = 3;

/** The best targets around the whole map, each once, from the exit nearest to it. */
export function pickHuntingTargets(
  systems: MapSystemNode[],
  hunting: MapSystemHunting[],
): HuntingPick[] {
  const nodes = new Map(systems.map((s) => [s.systemId, s]));
  const nearest = new Map<number, HuntingPick>();
  for (const { systemId, targets } of hunting) {
    const exit = nodes.get(systemId);
    if (!exit) continue;
    for (const target of targets) {
      const found = nearest.get(target.systemId);
      if (found && found.jumps <= target.jumps) continue;
      nearest.set(target.systemId, { ...target, exitName: exit.alias?.trim() || exit.name });
    }
  }
  return [...nearest.values()]
    .sort((a, b) => b.score - a.score || a.jumps - b.jumps || a.systemId - b.systemId)
    .slice(0, HUNTING_PICKS);
}
