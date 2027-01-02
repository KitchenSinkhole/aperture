import { z } from 'zod';
import type { MapGang } from '@/types';

/** How far back a kill still places a gang. */
export const GANG_WINDOW_MS = 2 * 60 * 60_000;

/** A kill as cached: `attackers` is the raw killmail array. */
export type GangKill = { systemId: number; killedAt: Date; attackers: unknown };

export type GangViewer = { corporationId: number | null; allianceId: number | null };

// NPC attackers carry no `character_id`, so they fail here along with malformed ones.
const pilotSchema = z.object({
  character_id: z.number().int(),
  corporation_id: z.number().int().optional(),
  alliance_id: z.number().int().optional(),
});
type Pilot = z.infer<typeof pilotSchema>;

type Gang = {
  pilots: Set<number>;
  kills: number;
  firstMs: number;
  lastMs: number;
  friendly: boolean;
};

function readPilots(attackers: unknown): Pilot[] {
  if (!Array.isArray(attackers)) return [];
  return attackers.flatMap((attacker) => {
    const pilot = pilotSchema.safeParse(attacker);
    return pilot.success ? [pilot.data] : [];
  });
}

// EVE reserves these ids for NPC corporations, whose members are strangers to each other.
const isNpcCorporation = (id: number) => id >= 1_000_000 && id < 2_000_000;

const fliesWith = (viewer: GangViewer) => (pilot: Pilot) =>
  (pilot.corporation_id !== undefined &&
    pilot.corporation_id === viewer.corporationId &&
    !isNpcCorporation(pilot.corporation_id)) ||
  (pilot.alliance_id !== undefined && pilot.alliance_id === viewer.allianceId);

/**
 * The gangs behind a set of kills. Kills in one system that share a player
 * attacker, directly or through other kills, are one gang; kills with no player
 * attacker count for none. A gang with any pilot of the viewer's player corporation
 * or alliance is left out whole; a shared NPC corporation does not count.
 */
export function findGangs(kills: GangKill[], viewer: GangViewer): MapGang[] {
  const isFriendly = fliesWith(viewer);
  const bySystem = new Map<number, Gang[]>();
  for (const kill of kills) {
    const pilots = readPilots(kill.attackers);
    if (pilots.length === 0) continue;
    const killedMs = kill.killedAt.getTime();
    const gang: Gang = {
      pilots: new Set(pilots.map((p) => p.character_id)),
      kills: 1,
      firstMs: killedMs,
      lastMs: killedMs,
      friendly: pilots.some(isFriendly),
    };
    const apart: Gang[] = [];
    for (const other of bySystem.get(kill.systemId) ?? []) {
      if (!pilots.some((p) => other.pilots.has(p.character_id))) {
        apart.push(other);
        continue;
      }
      for (const id of other.pilots) gang.pilots.add(id);
      gang.kills += other.kills;
      gang.firstMs = Math.min(gang.firstMs, other.firstMs);
      gang.lastMs = Math.max(gang.lastMs, other.lastMs);
      gang.friendly ||= other.friendly;
    }
    bySystem.set(kill.systemId, [...apart, gang]);
  }
  return [...bySystem].flatMap(([systemId, gangs]) =>
    gangs
      .filter((gang) => !gang.friendly)
      .map((gang) => ({
        systemId,
        pilots: gang.pilots.size,
        kills: gang.kills,
        firstAt: new Date(gang.firstMs).toISOString(),
        lastAt: new Date(gang.lastMs).toISOString(),
      })),
  );
}
