import { z } from 'zod';
import type { MapCamp, MapGang } from '@/types';

/** How far back a kill still places a gang. */
export const GANG_WINDOW_MS = 2 * 60 * 60_000;

/** How close to a stargate a kill must be to count as one made on it, in metres. */
export const CAMP_RANGE_M = 100_000;
/** How long a gang must have been killing on one gate to look like a camp. */
export const CAMP_MIN_SPAN_MS = 5 * 60_000;

type Position = { x: number; y: number; z: number };

/** A kill as cached: `attackers` and `position` (the victim's) are raw killmail values. */
export type GangKill = { systemId: number; killedAt: Date; attackers: unknown; position: unknown };

/** A stargate in `systemId`, named by the system it leads to. */
export type GangGate = { systemId: number; leadsTo: string; position: Position };

export type GangViewer = { corporationId: number | null; allianceId: number | null };

// NPC attackers carry no `character_id`, so they fail here along with malformed ones.
const pilotSchema = z.object({
  character_id: z.number().int(),
  corporation_id: z.number().int().optional(),
  alliance_id: z.number().int().optional(),
});
type Pilot = z.infer<typeof pilotSchema>;

const positionSchema = z.object({ x: z.number(), y: z.number(), z: z.number() });

type ReadKill = { killedMs: number; pilots: number[]; position: Position | null };
type Gang = { pilots: Set<number>; kills: ReadKill[] };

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

const isOnGate = (gate: GangGate) => (kill: ReadKill) =>
  kill.position !== null &&
  Math.hypot(
    kill.position.x - gate.position.x,
    kill.position.y - gate.position.y,
    kill.position.z - gate.position.z,
  ) <= CAMP_RANGE_M;

/** The gates on which these kills of one gang look like a camp. Each gate is judged by its own kills alone. */
function findCamps(kills: ReadKill[], gates: GangGate[]): MapCamp[] {
  return gates.flatMap((gate) => {
    const onGate = kills.filter(isOnGate(gate));
    const times = onGate.map((kill) => kill.killedMs);
    const lastMs = Math.max(...times);
    if (onGate.length < 2 || lastMs - Math.min(...times) < CAMP_MIN_SPAN_MS) return [];
    return [
      {
        gate: gate.leadsTo,
        pilots: new Set(onGate.flatMap((kill) => kill.pilots)).size,
        lastAt: new Date(lastMs).toISOString(),
      },
    ];
  });
}

/**
 * The gangs behind a set of kills. Kills in one system that share a player
 * attacker, directly or through other kills, are one gang; kills with no player
 * attacker count for none. Gangs of which more than half flies for the viewer's
 * own side are left out: their player corporation or alliance, never a shared
 * NPC corporation. Each gang carries the camps it seems to hold on the `gates`.
 */
export function findGangs(kills: GangKill[], viewer: GangViewer, gates: GangGate[]): MapGang[] {
  const read = kills.map((kill) => ({ ...kill, pilots: readPilots(kill.attackers) }));
  const ownSide = new Set(
    read.flatMap((kill) => kill.pilots.filter(isOwnSide(viewer)).map((p) => p.character_id)),
  );
  const bySystem = new Map<number, Gang[]>();
  for (const { systemId, killedAt, pilots, position } of read) {
    if (pilots.length === 0) continue;
    const ids = pilots.map((p) => p.character_id);
    const gang: Gang = {
      pilots: new Set(ids),
      kills: [
        {
          killedMs: killedAt.getTime(),
          pilots: ids,
          position: positionSchema.safeParse(position).data ?? null,
        },
      ],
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
      gang.kills.push(...other.kills);
    }
    bySystem.set(systemId, [...apart, gang]);
  }
  const mostlyOwn = ({ pilots }: Gang) =>
    [...pilots].filter((id) => ownSide.has(id)).length > pilots.size / 2;
  return [...bySystem].flatMap(([systemId, gangs]) => {
    const gatesHere = gates.filter((gate) => gate.systemId === systemId);
    return gangs
      .filter((gang) => !mostlyOwn(gang))
      .map((gang) => ({
        systemId,
        pilots: gang.pilots.size,
        lastAt: new Date(Math.max(...gang.kills.map((kill) => kill.killedMs))).toISOString(),
        camps: findCamps(gang.kills, gatesHere),
      }));
  });
}
