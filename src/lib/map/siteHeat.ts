import type { MapSignature } from '@/types';

/** The count at which a system's site heat is at its strongest. */
export const SITE_HEAT_PEAK = 4;

/**
 * Heat per `ap_map_system.id` from how many of its signatures are in one group;
 * systems with none are absent.
 */
export function computeSiteHeat(
  signatures: MapSignature[],
  groupKey: 'gas' | 'ore',
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const sig of signatures) {
    if (sig.groupKey !== groupKey) continue;
    counts.set(sig.mapSystemId, (counts.get(sig.mapSystemId) ?? 0) + 1);
  }
  return new Map(
    [...counts].map(([id, count]) => [id, Math.min(count, SITE_HEAT_PEAK) / SITE_HEAT_PEAK]),
  );
}
