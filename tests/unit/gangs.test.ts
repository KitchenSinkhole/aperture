import { describe, expect, it } from 'vitest';
import { findGangs, type GangKill } from '@/lib/map/gangs';

const J1 = 31000001;
const J2 = 31000002;
const CORP = 98000001;
const ALLIANCE = 99000001;
const T0 = Date.parse('2027-01-02T12:00:00Z');
const STRANGER = { corporationId: 98999999, allianceId: 99999999 };

const pilot = (id: number, corporationId = CORP, allianceId?: number) => ({
  character_id: id,
  corporation_id: corporationId,
  ...(allianceId === undefined ? {} : { alliance_id: allianceId }),
  ship_type_id: 587,
});
const NPC = { faction_id: 500021, ship_type_id: 47724 };

const kill = (minute: number, attackers: unknown, systemId = J1): GangKill => ({
  systemId,
  killedAt: new Date(T0 + minute * 60_000),
  attackers,
});
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();

describe('findGangs', () => {
  it('joins two kills that share a pilot into one gang', () => {
    const gangs = findGangs(
      [kill(0, [pilot(1), pilot(2)]), kill(7, [pilot(2), pilot(3)])],
      STRANGER,
    );
    expect(gangs).toEqual([{ systemId: J1, pilots: 3, kills: 2, firstAt: at(0), lastAt: at(7) }]);
  });

  it('keeps kills that share no pilot apart, even within one corporation', () => {
    const gangs = findGangs([kill(0, [pilot(1)]), kill(1, [pilot(2)])], STRANGER);
    expect(gangs).toHaveLength(2);
  });

  it('never joins gangs across systems', () => {
    const gangs = findGangs([kill(0, [pilot(1)], J1), kill(1, [pilot(1)], J2)], STRANGER);
    expect(gangs.map((g) => [g.systemId, g.kills])).toEqual([
      [J1, 1],
      [J2, 1],
    ]);
  });

  it('groups the same way whatever order the kills come in', () => {
    const a = kill(0, [pilot(1), pilot(2)]);
    const b = kill(5, [pilot(3), pilot(4)]);
    // Ties the first two together.
    const c = kill(9, [pilot(2), pilot(3)]);
    const expected = [{ systemId: J1, pilots: 4, kills: 3, firstAt: at(0), lastAt: at(9) }];
    for (const order of [
      [a, b, c],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ]) {
      expect(findGangs(order, STRANGER)).toEqual(expected);
    }
  });

  it('finds no gang behind a kill by NPCs alone', () => {
    expect(findGangs([kill(0, [NPC, NPC])], STRANGER)).toEqual([]);
  });

  it('counts only players when NPCs are on the kill too', () => {
    expect(findGangs([kill(0, [NPC, pilot(1)])], STRANGER)[0]?.pilots).toBe(1);
  });

  it.each([
    ['corporation', { corporationId: CORP, allianceId: null }],
    ['alliance', { corporationId: 98999999, allianceId: ALLIANCE }],
  ])("leaves out a whole gang with one pilot of the viewer's %s", (_what, viewer) => {
    const foreign = 98000002;
    const shared = pilot(2, foreign);
    const friend = pilot(1, CORP, ALLIANCE);
    const alone = kill(3, [shared, pilot(3, foreign)]);
    const together = kill(0, [friend, shared]);
    const stranger = kill(4, [pilot(9, foreign)]);
    for (const order of [
      [together, alone, stranger],
      [alone, stranger, together],
    ]) {
      expect(findGangs(order, viewer)).toEqual([
        { systemId: J1, pilots: 1, kills: 1, firstAt: at(4), lastAt: at(4) },
      ]);
    }
  });

  it('keeps a gang that shares only an NPC corporation with the viewer', () => {
    const npcCorporation = 1000167;
    const viewer = { corporationId: npcCorporation, allianceId: null };
    const gangs = findGangs([kill(0, [pilot(1, npcCorporation), pilot(2)])], viewer);
    expect(gangs).toEqual([{ systemId: J1, pilots: 2, kills: 1, firstAt: at(0), lastAt: at(0) }]);
  });

  it('does not take a missing alliance for a shared one', () => {
    const gangs = findGangs([kill(0, [pilot(1)])], { corporationId: null, allianceId: null });
    expect(gangs).toHaveLength(1);
  });

  it('skips a malformed attacker and keeps the rest of the kill', () => {
    const gangs = findGangs(
      [kill(0, [null, 'x', { character_id: '1' }, { character_id: 1.5 }, pilot(7)])],
      STRANGER,
    );
    expect(gangs).toEqual([{ systemId: J1, pilots: 1, kills: 1, firstAt: at(0), lastAt: at(0) }]);
  });

  it.each([null, undefined, {}])('ignores a kill whose attackers are %j', (attackers) => {
    expect(findGangs([kill(0, attackers)], STRANGER)).toEqual([]);
  });
});
