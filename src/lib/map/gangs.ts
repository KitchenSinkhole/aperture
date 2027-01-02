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

const isOwnSide = (viewer: GangViewer) => (pilot: Pilot) =>
  (pilot.corporation_id !== undefined &&
    pilot.corporation_id === viewer.corporationId &&
    !isNpcCorporation(pilot.corporation_id)) ||
  (pilot.alliance_id !== undefined && pilot.alliance_id === viewer.allianceId);

/**
 * The gangs behind a set of kills. Kills in one system that share a player
 * attacker, directly or through other kills, are one gang; kills with no player
 * attacker count for none. Gangs of which more than half flies for the viewer's
 * own side are left out: their player corporation or alliance, never a shared
 * NPC corporation.
 */
export function findGangs(kills: GangKill[], viewer: GangViewer): MapGang[] {
  const read = kills.map((kill) => ({ ...kill, pilots: readPilots(kill.attackers) }));
  const ownSide = new Set(
    read.flatMap((kill) => kill.pilots.filter(isOwnSide(viewer)).map((p) => p.character_id)),
  );
  const bySystem = new Map<number, Gang[]>();
  for (const { systemId, killedAt, pilots } of read) {
    if (pilots.length === 0) continue;
    const killedMs = killedAt.getTime();
    const gang: Gang = {
      pilots: new Set(pilots.map((p) => p.character_id)),
      kills: 1,
      firstMs: killedMs,
      lastMs: killedMs,
    };
    // Own pilots do not join kills: one who shot a friend by accident would
    // otherwise make a single gang of the enemy's and their own fleet.
    const links = [...gang.pilots].filter((id) => !ownSide.has(id));
    const apart: Gang[] = [];
    for (const other of bySystem.get(systemId) ?? []) {
      if (!links.some((id) => other.pilots.has(id))) {
        apart.push(other);
        continue;
      }
      for (const id of other.pilots) gang.pilots.add(id);
      gang.kills += other.kills;
      gang.firstMs = Math.min(gang.firstMs, other.firstMs);
      gang.lastMs = Math.max(gang.lastMs, other.lastMs);
    }
    bySystem.set(systemId, [...apart, gang]);
  }
  const mostlyOwn = ({ pilots }: Gang) =>
    [...pilots].filter((id) => ownSide.has(id)).length > pilots.size / 2;
  return [...bySystem].flatMap(([systemId, gangs]) =>
    gangs
      .filter((gang) => !mostlyOwn(gang))
      .map((gang) => ({
        systemId,
        pilots: gang.pilots.size,
        kills: gang.kills,
        firstAt: new Date(gang.firstMs).toISOString(),
        lastAt: new Date(gang.lastMs).toISOString(),
      })),
  );
}
