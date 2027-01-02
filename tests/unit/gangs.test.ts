import { describe, expect, it } from 'vitest';
import {
  CAMP_RANGE_M,
  findGangs as findGangsAt,
  type GangGate,
  type GangKill,
  type GangViewer,
} from '@/lib/map/gangs';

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

const kill = (
  minute: number,
  attackers: unknown,
  systemId = J1,
  position: unknown = undefined,
): GangKill => ({
  systemId,
  killedAt: new Date(T0 + minute * 60_000),
  attackers,
  position,
});
const findGangs = (kills: GangKill[], viewer: GangViewer) => findGangsAt(kills, viewer, []);
const at = (minute: number) => new Date(T0 + minute * 60_000).toISOString();

describe('findGangs', () => {
  it('joins two kills that share a pilot into one gang', () => {
    const gangs = findGangs(
      [kill(0, [pilot(1), pilot(2)]), kill(7, [pilot(2), pilot(3)])],
      STRANGER,
    );
    expect(gangs).toEqual([{ systemId: J1, pilots: 3, lastAt: at(7), camps: [] }]);
  });

  it('keeps kills that share no pilot apart, even within one corporation', () => {
    const gangs = findGangs([kill(0, [pilot(1)]), kill(1, [pilot(2)])], STRANGER);
    expect(gangs).toHaveLength(2);
  });

  it('never joins gangs across systems', () => {
    const gangs = findGangs([kill(0, [pilot(1)], J1), kill(1, [pilot(1)], J2)], STRANGER);
    expect(gangs.map((g) => [g.systemId, g.pilots])).toEqual([
      [J1, 1],
      [J2, 1],
    ]);
  });

  it('groups the same way whatever order the kills come in', () => {
    const a = kill(0, [pilot(1), pilot(2)]);
    const b = kill(5, [pilot(3), pilot(4)]);
    // Ties the first two together.
    const c = kill(9, [pilot(2), pilot(3)]);
    const expected = [{ systemId: J1, pilots: 4, lastAt: at(9), camps: [] }];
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
      const expected = [{ systemId: J1, pilots: 4, lastAt: at(4), camps: [] }];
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
    expect(gangs).toEqual([{ systemId: J1, pilots: 2, lastAt: at(0), camps: [] }]);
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
    expect(gangs).toEqual([{ systemId: J1, pilots: 1, lastAt: at(0), camps: [] }]);
  });

  it.each([null, undefined, {}])('ignores a kill whose attackers are %j', (attackers) => {
    expect(findGangs([kill(0, attackers)], STRANGER)).toEqual([]);
  });

  describe('camps', () => {
    const TAMA = 30002813;
    // Where Tama's gates really stand.
    const NOURVUKAIKEN = { x: 4386820546560, y: 1099574845440, z: 426254376960 };
    const SUJARENTO = { x: 1400431288320, y: -26949672960, z: -196384972800 };
    const GATES: GangGate[] = [
      { systemId: TAMA, leadsTo: 'Nourvukaiken', position: NOURVUKAIKEN },
      { systemId: TAMA, leadsTo: 'Sujarento', position: SUJARENTO },
    ];
    const KM = 1_000;
    const near = (gate: typeof SUJARENTO, metres = 20 * KM) => ({ ...gate, x: gate.x + metres });
    const PAIR = [pilot(1), pilot(2)];
    const campsOf = (kills: GangKill[], gates = GATES) =>
      findGangsAt(kills, STRANGER, gates).flatMap((gang) => gang.camps);
    const onGates = (...kills: [minute: number, position: unknown, attackers?: unknown][]) =>
      campsOf(
        kills.map(([minute, position, attackers = PAIR]) =>
          kill(minute, attackers, TAMA, position),
        ),
      );

    it('takes two kills five minutes apart on one gate for a camp, and names the gate', () => {
      expect(onGates([0, near(NOURVUKAIKEN)], [5, near(NOURVUKAIKEN)])).toEqual([
        { gate: 'Nourvukaiken', pilots: 2, lastAt: at(5) },
      ]);
      expect(onGates([0, near(NOURVUKAIKEN)], [5 - 1 / 60, near(NOURVUKAIKEN)])).toEqual([]);
      expect(onGates([0, near(NOURVUKAIKEN)])).toEqual([]);
    });

    it('counts a kill up to 100 km from the gate, in any direction', () => {
      const first = [0, NOURVUKAIKEN] as const;
      expect(CAMP_RANGE_M).toBe(100 * KM);
      expect(onGates([...first], [9, near(NOURVUKAIKEN, 100 * KM)])).toHaveLength(1);
      expect(onGates([...first], [9, near(NOURVUKAIKEN, -100 * KM)])).toHaveLength(1);
      expect(onGates([...first], [9, near(NOURVUKAIKEN, 100 * KM + 1)])).toEqual([]);
      const { x, y, z } = NOURVUKAIKEN;
      const offBy = (d: number) => ({ x: x + d, y: y - d, z: z + d });
      expect(onGates([...first], [9, offBy(57 * KM)])).toHaveLength(1);
      expect(onGates([...first], [9, offBy(58 * KM)])).toEqual([]);
    });

    it('does not add up kills on two gates', () => {
      expect(onGates([0, near(NOURVUKAIKEN)], [9, near(SUJARENTO)])).toEqual([]);
    });

    it('does not count a kill away from the gate', () => {
      const away = { x: 0, y: 0, z: 0 };
      expect(onGates([0, near(NOURVUKAIKEN)], [9, away])).toEqual([]);
      // Nor does it stretch the time on the gate, or move the last kill there.
      expect(onGates([0, away], [7, near(SUJARENTO)], [9, near(SUJARENTO)])).toEqual([]);
      expect(onGates([0, near(SUJARENTO)], [6, near(SUJARENTO)], [20, away])).toEqual([
        { gate: 'Sujarento', pilots: 2, lastAt: at(6) },
      ]);
    });

    it('finds each gate a gang camps', () => {
      const camps = onGates(
        [0, near(NOURVUKAIKEN)],
        [2, near(SUJARENTO)],
        [8, near(NOURVUKAIKEN)],
        [9, near(SUJARENTO)],
      );
      expect(camps.map((camp) => [camp.gate, camp.lastAt])).toEqual([
        ['Nourvukaiken', at(8)],
        ['Sujarento', at(9)],
      ]);
    });

    it('counts the distinct pilots on the kills at the gate, not the whole gang', () => {
      const gangs = findGangsAt(
        [
          kill(0, [pilot(1), pilot(2), NPC], TAMA, near(NOURVUKAIKEN)),
          kill(6, [pilot(2), pilot(3)], TAMA, near(NOURVUKAIKEN)),
          kill(8, [1, 4, 5, 6, 7].map((id) => pilot(id)), TAMA, { x: 0, y: 0, z: 0 }),
        ],
        STRANGER,
        GATES,
      );
      expect(gangs).toEqual([
        {
          systemId: TAMA,
          pilots: 7,
          lastAt: at(8),
          camps: [{ gate: 'Nourvukaiken', pilots: 3, lastAt: at(6) }],
        },
      ]);
    });

    it('does not make a camp of two gangs with one kill each on the gate', () => {
      expect(
        onGates([0, near(NOURVUKAIKEN), [pilot(1)]], [9, near(NOURVUKAIKEN), [pilot(2)]]),
      ).toEqual([]);
    });

    it('finds the same camps whatever order the kills come in', () => {
      const a = kill(0, [pilot(1), pilot(2)], TAMA, near(NOURVUKAIKEN));
      const b = kill(6, [pilot(3)], TAMA, near(NOURVUKAIKEN));
      // Ties the first two together, away from any gate.
      const tie = kill(3, [pilot(2), pilot(3)], TAMA, { x: 0, y: 0, z: 0 });
      for (const order of [
        [a, b, tie],
        [a, tie, b],
        [b, a, tie],
        [b, tie, a],
        [tie, a, b],
        [tie, b, a],
      ]) {
        expect(campsOf(order)).toEqual([{ gate: 'Nourvukaiken', pilots: 3, lastAt: at(6) }]);
      }
    });

    it.each([
      ['missing', undefined],
      ['null', null],
      ['incomplete', { x: NOURVUKAIKEN.x, y: NOURVUKAIKEN.y }],
      ['text', { x: '4386820546560', y: '1099574845440', z: '426254376960' }],
    ])('keeps a gang whose kills have a %s position, without a camp', (_what, position) => {
      const gangs = findGangsAt(
        [kill(0, PAIR, TAMA, position), kill(9, PAIR, TAMA, position)],
        STRANGER,
        GATES,
      );
      expect(gangs).toEqual([{ systemId: TAMA, pilots: 2, lastAt: at(9), camps: [] }]);
    });

    it('finds no camp without gate data, or in a system without gates', () => {
      const kills = (systemId: number) =>
        [0, 9].map((minute) => kill(minute, PAIR, systemId, near(NOURVUKAIKEN)));
      expect(campsOf(kills(TAMA), [])).toEqual([]);
      // A wormhole system, at the very coordinates of another system's gate.
      expect(findGangsAt(kills(J1), STRANGER, GATES)).toEqual([
        { systemId: J1, pilots: 2, lastAt: at(9), camps: [] },
      ]);
    });

    it("leaves out the viewer's own side before looking for camps", () => {
      const kills = [0, 9].map((minute) => kill(minute, PAIR, TAMA, near(NOURVUKAIKEN)));
      expect(findGangsAt(kills, { corporationId: CORP, allianceId: null }, GATES)).toEqual([]);
    });
  });
});
