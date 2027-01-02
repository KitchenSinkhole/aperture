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

  describe('with pilots of the viewer on the kills', () => {
    const FOREIGN = 98000002;
    const viewer = { corporationId: CORP, allianceId: null };
    const own = (id: number) => pilot(id, CORP);
    const enemy = (id: number) => pilot(id, FOREIGN);
    const sizes = (...kills: GangKill[]) =>
      findGangs(kills, viewer)
        .map((g) => g.pilots)
        .sort();

    it.each([
      ['corporation', viewer],
      ['alliance', { corporationId: 98999999, allianceId: ALLIANCE }],
    ])("hides a gang mostly of the viewer's %s", (_what, side) => {
      const friends = [pilot(1, CORP, ALLIANCE), pilot(2, CORP, ALLIANCE)];
      expect(findGangs([kill(0, [...friends, enemy(3)])], side)).toEqual([]);
    });

    it('shows an enemy gang with one or two own pilots in it', () => {
      const enemies = [enemy(11), enemy(12), enemy(13)];
      expect(sizes(kill(0, [...enemies, own(1)]))).toEqual([4]);
      expect(sizes(kill(0, [...enemies, own(1), own(2)]))).toEqual([5]);
    });

    it('shows a gang of which exactly half is own', () => {
      expect(sizes(kill(0, [enemy(11), own(1)]))).toEqual([2]);
    });

    it('counts each pilot once towards the majority, however many kills they are on', () => {
      const kills = [0, 1, 2].map((minute) => kill(minute, [own(1), enemy(11)]));
      expect(sizes(...kills, kill(3, [enemy(11), enemy(12)]))).toEqual([3]);
    });

    it('does not let a friendly-fire pilot join an enemy gang to their own fleet', () => {
      const ownFleet = [1, 2, 3, 4, 5, 6].map(own);
      const friendlyFire = kill(0, [enemy(11), enemy(12), own(1)]);
      const byEnemies = kill(4, [enemy(12), enemy(13)]);
      const byOwnFleet = kill(2, ownFleet);
      const expected = [{ systemId: J1, pilots: 4, kills: 2, firstAt: at(0), lastAt: at(4) }];
      for (const order of [
        [friendlyFire, byEnemies, byOwnFleet],
        [friendlyFire, byOwnFleet, byEnemies],
        [byEnemies, friendlyFire, byOwnFleet],
        [byEnemies, byOwnFleet, friendlyFire],
        [byOwnFleet, friendlyFire, byEnemies],
        [byOwnFleet, byEnemies, friendlyFire],
      ]) {
        expect(findGangs(order, viewer)).toEqual(expected);
      }
    });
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
