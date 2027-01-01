// Dev-only seed: an "Audit Demo" map with months of simulated history, for trying the
// audit console at production size. Re-running replaces the map and its pilots, so the
// newest events are always from the last few minutes. See the companion for usage.
import { loadEnvConfig } from '@next/env';
import type { PoolClient } from 'pg';
import type { MapEventPayload } from '@/lib/realtime/protocol';
import type {
  AuditJump,
  AuditPrev,
  ConnectionDeathCause,
  SignatureGroupKey,
  WhJumpMass,
} from '@/types';

// Load .env before any env-reading import.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== 'production');

const MAP_NAME = 'Audit Demo';
/** Fake pilots occupy this id range, well outside real EVE characters. */
const CHAR_ID_BASE = 2_000_001_000;
const CHAR_ID_END = 2_000_001_999;
const FLUSH_ROWS = 4000;

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const SIG_TTL = 48 * HOUR;
const WH_MAX_LIFE = 53 * HOUR;
const EOL_REAP = 276 * MIN;
const CRITICAL_REAP = 75 * MIN;

function numberArg(name: string, fallback: number): number {
  const raw = process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`--${name} must be a positive number`);
  return value;
}
const DAYS = numberArg('days', 180);
const RATE = numberArg('rate', 1);
const IS_REMOVE = process.argv.includes('--remove');

// --- deterministic randomness -------------------------------------------------

let rngState = 0x5eed;
function rnd(): number {
  rngState = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (p: number) => rnd() < p;
const between = (a: number, b: number) => a + rnd() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
const gap = (perDay: number) => (-Math.log(1 - rnd()) * DAY) / perDay;
function weighted<T>(list: readonly T[], weight: (item: T) => number): T {
  const total = list.reduce((sum, item) => sum + weight(item), 0);
  let left = rnd() * total;
  for (const item of list) if ((left -= weight(item)) <= 0) return item;
  return list[list.length - 1]!;
}
const iso = (t: number) => new Date(t).toISOString();

// --- vocabulary ---------------------------------------------------------------

const ACCOUNTS: string[][] = [
  ['Sable Rourke', 'Sable Scout', 'Rourke Hauling'],
  ['Ilse Varennikov', 'Ilse Two'],
  ['Tobin Achura', 'Tobin Cyno', 'Achura Probes'],
  ['Maelle Corvair', 'Corvair Rolling Co'],
  ['Hadrian Voss', 'Voss Dread Alt', 'Hadrian Eyes'],
  ['Juno Kestrane'],
  ['Petra Nihil', 'Nihil Scanner'],
  ['Oskar Lindqvist', 'Oskar Logi'],
  ['Renn Takamura', 'Takamura Holeclose', 'Renn Huffer'],
  ['Cassia Dunmore', 'Cassia Alt One'],
  ['Brannoc Hale'],
  ['Yseult Marrow', 'Marrow Bait'],
  ['Dax Obsidian', 'Obsidian Cloaky'],
  ['Noor Halvane', 'Halvane PI'],
  ['Gideon Stroud', 'Stroud Sabre'],
  ['Lyra Vantongeren'],
  ['Mikkel Auren', 'Auren Eyes', 'Auren Hole Control'],
  ['Saffi Okonedo', 'Okonedo Mining'],
  ['Corwin Thrace', 'Thrace Devoter'],
  ["Ansel D'Arcy", "D'Arcy Junior"],
  ['Wren Solari', 'Solari Scan'],
  ['Kaspar Iden'],
  ['Thessaly Quill', 'Quill Quietly'],
  ['Bo Ferrant', 'Bo Ferrant II'],
  ['Inga Stellmacher', 'Stellmacher Orca'],
  ['Vex Tarkannen', 'Vex Spare'],
  ['Emrys Falk', 'Falk Forward Scout'],
  ['Dilara Sen'],
  ['Roland Mirecourt', 'Mirecourt Alt'],
  ['Zuri Blackwood', 'Blackwood Probing'],
  ['Hollis Grane', 'Grane Train'],
  ['Pavel Ostrovar'],
  ['Simone Achterberg', 'Achterberg Gas'],
  ['Quentin Rusk', 'Rusk Recon'],
  ['Naia Felwinter'],
  ['Tamsin Orr', 'Orr Else'],
];
const SABOTEUR = 'Vex Tarkannen';
const ROLES = ['Senior Officer', 'Scout Lead', 'Diplomat', 'Recruiter'];

const SITES: Record<Exclude<SignatureGroupKey, 'wormhole'>, string[]> = {
  combat: ['Fortification Frontier Stronghold', 'Oruze Osobnyk', 'Core Garrison', 'Perimeter Ambush Point', 'Frontier Barracks', 'The Mirror', 'Quarantine Area', 'Core Citadel'],
  relic: ['Forgotten Perimeter Coronation Platform', 'Forgotten Perimeter Power Array', 'Forgotten Frontier Quarantine Outpost', 'Forgotten Core Data Field', 'Ruined Sansha Monument Site'],
  data: ['Unsecured Perimeter Amplifier', 'Unsecured Frontier Database', 'Unsecured Core Emergence', 'Unsecured Perimeter Comms Relay', 'Local Serpentis Mainframe'],
  gas: ['Barren Perimeter Reservoir', 'Token Perimeter Reservoir', 'Ordinary Perimeter Reservoir', 'Sizeable Perimeter Reservoir', 'Vital Core Reservoir', 'Instrumental Core Reservoir'],
  ore: ['Ordinary Perimeter Deposit', 'Common Perimeter Deposit', 'Exceptional Core Deposit', 'Unusual Core Deposit', 'Rarified Core Deposit'],
  ghost: ['Superior Blood Raider Covert Research Facility', 'Lesser Guristas Covert Research Facility'],
};
const INTEL = [
  'Two Astrahus and a Raitaru, all online.\nTimer seen at 19:00.',
  'Empty POS at P3 M1. Sticks up, no guns.',
  'Active farmers, EU evenings. Usually Rattlesnakes.',
  'Fortizar at P6. Sabre on the hole within 2 minutes.',
  'No structures on D-Scan from any planet.',
  'Friendly corp, do not shoot. Ask in the intel channel first.',
  'Gas huffers daily around downtime.',
  'Krab hole. Two Marauders, one Orca in the tower.',
];
const ALIASES = ['Farm', 'Krab Hole', 'Back Door', 'Neighbours', 'Highsec Exit', 'Dead End', 'Gas Station', 'Żółw', 'Trade Run', 'Do Not Roll', 'Sabre Camp'];
const SIG_NOTES = ['Do not warp at 0', 'Cleared, loot left', 'Bubble on the other side', 'Checked at 50 km', 'Half the gas is gone', 'Seen by a Buzzard, be quick'];
const NOTE_TITLES = ['Evac plan', 'Rolling fleet 20:00', 'Loot buyback', 'Cloaky camper', 'Structure timers', 'Scan duty', 'Import contracts', 'New bookmarks', 'Łańcuch na dziś', 'Fleet doctrine'];
const NOTE_BODIES = [
  '**Form up at 20:00 EVE.** Bring a [red]Devoter[/red] and two _battleships_.',
  '- [ ] Refuel the Astrahus\n- [x] Move the Orca\n- [ ] Roll the C5',
  '## Timers\n1. Raitaru armor 19:30\n2. Fortizar hull **tomorrow**',
  'See [the doctrine page](https://example.com/doctrine_v2) before you undock.',
  '~~Camper is gone~~ Still there. `Loki`, cloaked at 120 km.',
  '> Quote of the day: [green]nobody reads notes[/green]',
  'Nothing to see here.',
];

/** Ship type id and mass in kg. */
const SCOUTS: [number, number][] = [[605, 1_150_000], [11192, 1_270_000], [33468, 975_000], [22456, 1_285_000]];
const CRUISERS: [number, number][] = [[29990, 13_800_000], [29984, 14_400_000], [12017, 16_200_000], [22474, 13_500_000]];
const HEAVIES: [number, number][] = [[641, 98_400_000], [47466, 87_000_000], [47271, 78_000_000], [28606, 150_000_000]];

const HOLE_TOTAL: Record<WhJumpMass, number> = { s: 500e6, m: 1000e6, l: 2000e6, xl: 3300e6 };

// --- world --------------------------------------------------------------------

type Status = 'unknown' | 'friendly' | 'occupied' | 'hostile' | 'empty' | 'unscanned';
type Hole = { typeId: number; name: string; target: string | null };
type Universe = {
  id: number;
  name: string;
  security: string;
  trueSec: number | null;
  effect: string | null;
  region: string;
  constellation: string;
  statics: Hole[];
};
/** A signature as it exists in space, and how far the pilots have scanned it down. */
type SpaceSig = {
  sigId: string;
  group: SignatureGroupKey;
  name: string | null;
  classKind: 'signature' | 'anomaly';
  progress: 0 | 1 | 2;
  conn: Conn | null;
};
type Sig = {
  id: number;
  sys: Sys;
  conn: Conn | null;
  sigId: string;
  group: SignatureGroupKey | null;
  classKind: 'signature' | 'anomaly' | null;
  hole: Hole | null;
  name: string | null;
  notes: string | null;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
};
type Sys = {
  id: number;
  u: Universe;
  visible: boolean;
  alias: string | null;
  tag: string | null;
  intel: string | null;
  status: Status;
  locked: boolean;
  lockedBy: Pilot | null;
  rallyAt: number | null;
  x: number;
  y: number;
  depth: number;
  firstAddedAt: number;
  lastVisibleAt: number;
  updatedAt: number;
  conns: Set<Conn>;
  sigs: Map<string, Sig>;
  space: SpaceSig[];
  lastPaste: number;
};
type Conn = {
  id: number;
  source: Sys;
  target: Sys;
  scope: 'wh' | 'stargate' | 'jumpbridge' | 'abyssal';
  mass: 'fresh' | 'reduced' | 'critical';
  size: WhJumpMass | null;
  realSize: WhJumpMass;
  eol: 'none' | 'eol' | 'critical';
  eolAt: number | null;
  eolSource: 'auto' | 'observed' | null;
  rolling: boolean;
  preserve: boolean;
  isStatic: boolean;
  bubbled: { source: boolean; target: boolean };
  bornAt: number;
  aliveAt: number;
  updatedAt: number;
  isDormant: boolean;
  isDead: boolean;
  isProtected: boolean;
  hole: Hole | null;
  used: number;
  jumps: AuditJump[];
  sigs: Set<Sig>;
};
type Note = {
  id: number;
  title: string;
  body: string | null;
  severity: 'neutral' | 'green' | 'yellow' | 'red';
  locked: boolean;
  x: number;
  y: number;
  by: Pilot;
  editedBy: Pilot;
  createdAt: number;
  updatedAt: number;
  isDead: boolean;
};
type Pilot = { id: number; name: string; account: number };
type Fate = 'rolled' | 'by_hand' | 'eol' | 'expired' | 'orphaned' | 'open';

type Kind = MapEventPayload['kind'];
type Patch<K extends Kind> = Omit<Extract<MapEventPayload, { kind: K }>, 'kind' | 'eventId'>;
type Pending = {
  t: number;
  kind: Kind;
  by: Pilot | null;
  patch: object;
  prev?: AuditPrev;
  jumps?: AuditJump[];
};

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? '').hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to seed: DATABASE_URL points at ${host}, not at this machine.`);
  }
  const { pool } = await import('@/db/client');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await removeDemo(client);
    const summary = IS_REMOVE ? 'Removed the audit demo.' : await seed(client);
    await client.query('COMMIT');
    // Fresh statistics and merged GIN lists, or the first searches are far slower than real ones.
    await client.query('VACUUM (ANALYZE) ap_map_event');
    console.log(summary);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function removeDemo(client: PoolClient) {
  await client.query(
    `DELETE FROM ap_map m WHERE name = $1 AND EXISTS (
       SELECT 1 FROM ap_map_event e JOIN ap_character c ON c.id = e.character_id
       WHERE e.map_id = m.id AND c.id BETWEEN $2 AND $3)`,
    [MAP_NAME, CHAR_ID_BASE, CHAR_ID_END],
  );
  await client.query(
    `DELETE FROM ap_user WHERE id IN (SELECT user_id FROM ap_character WHERE id BETWEEN $1 AND $2)`,
    [CHAR_ID_BASE, CHAR_ID_END],
  );
}

async function seed(client: PoolClient): Promise<string> {
  const { eventAuditColumns } = await import('@/lib/map/mutations/core');
  const { auditSystemIds } = await import('@/lib/map/auditDescribe');
  const { mapEventPayloadSchema } = await import('@/lib/realtime/protocol');

  const NOW = Date.now();
  const START = NOW - DAYS * DAY;

  // --- static data and owner ---

  const { rows: admins } = await client.query<{ id: string; name: string; corporation_id: string }>(
    `SELECT id, name, corporation_id FROM ap_character
     WHERE authz_level = 'admin' AND status = 'active' AND corporation_id IS NOT NULL ORDER BY id LIMIT 1`,
  );
  const admin = admins[0];
  if (!admin) throw new Error('No admin character with a corporation: sign in once first.');

  const { rows: holeRows } = await client.query<{ type_id: number; name: string; target_class: string | null }>(
    'SELECT type_id, name, target_class FROM universe_wormhole',
  );
  const holes = new Map(
    holeRows.map((h) => [h.type_id, { typeId: h.type_id, name: h.name, target: h.target_class }]),
  );
  const k162 = [...holes.values()].find((h) => h.name === 'K162') ?? null;
  const { rows: universeRows } = await client.query<{
    id: number; name: string; security: string; true_sec: number | null; effect: string | null;
    region: string; constellation: string; statics: number[];
  }>(
    `SELECT s.id, s.name, s.security, s.true_sec, s.effect, r.name AS region, c.name AS constellation,
            ARRAY(SELECT type_id FROM universe_system_static st WHERE st.system_id = s.id ORDER BY 1) AS statics
     FROM universe_system s
     JOIN universe_constellation c ON c.id = s.constellation_id
     JOIN universe_region r ON r.id = c.region_id
     WHERE s.security IN ('C1','C2','C3','C4','C5','C6','H','L','0.0') ORDER BY s.id`,
  );
  const universe: Universe[] = universeRows.map((r) => ({
    id: r.id,
    name: r.name,
    security: r.security,
    trueSec: r.true_sec,
    effect: r.effect,
    region: r.region,
    constellation: r.constellation,
    statics: r.statics.map((id) => holes.get(id)).filter((h): h is Hole => !!h),
  }));
  const homeUniverse =
    universe.find((u) => u.security === 'C2' && ['H', 'C5'].every((c) => u.statics.some((s) => s.target === c))) ??
    universe.find((u) => u.security === 'C2' && u.statics.length > 1);
  if (!homeUniverse) throw new Error('No wormhole systems with statics: run `pnpm sde:bootstrap` first.');
  // A limited pool per class, so that systems come back and have several stints.
  const byClass = new Map<string, Universe[]>();
  for (const u of universe) byClass.set(u.security, [...(byClass.get(u.security) ?? []), u]);
  for (const [cls, list] of byClass) {
    byClass.set(cls, list.map((u) => ({ u, k: rnd() })).sort((a, b) => a.k - b.k).slice(0, 190).map((e) => e.u));
  }
  const { rows: gateRows } = await client.query<{ a: number; b: number }>(
    'SELECT from_system_id AS a, to_system_id AS b FROM universe_stargate_edge',
  );
  const gates = new Map<number, number[]>();
  for (const { a, b } of gateRows) gates.set(a, [...(gates.get(a) ?? []), b]);
  const universeById = new Map(universe.map((u) => [u.id, u]));

  // --- map and pilots (real foreign keys and cascades apply to these) ---

  const { rows: mapRows } = await client.query<{ id: string }>(
    `INSERT INTO ap_map (name, scope, type, owner_corporation_id, track_abyssal_jumps, auto_eol_connections, created_at, updated_at)
     VALUES ($1, 'all', 'corp', $2, true, true, $3, $3) RETURNING id`,
    [MAP_NAME, admin.corporation_id, iso(START)],
  );
  const mapId = mapRows[0]!.id;

  const accounts: Pilot[][] = [];
  let nextChar = CHAR_ID_BASE;
  for (const names of ACCOUNTS) {
    const { rows } = await client.query<{ id: number }>('INSERT INTO ap_user DEFAULT VALUES RETURNING id');
    const userId = rows[0]!.id;
    const pilots = names.map((name) => ({ id: nextChar++, name, account: accounts.length }));
    for (const p of pilots) {
      await client.query(
        `INSERT INTO ap_character (id, user_id, name, owner_hash, auto_track_new_maps) VALUES ($1, $2, $3, $4, false)`,
        [p.id, userId, p.name, `seed-audit-demo-${p.id}`],
      );
    }
    await client.query('UPDATE ap_user SET main_character_id = $1 WHERE id = $2', [pilots[0]!.id, userId]);
    accounts.push(pilots);
  }
  const adminPilot: Pilot = { id: Number(admin.id), name: admin.name, account: -1 };
  const saboteur = accounts.flat().find((p) => p.name === SABOTEUR)!;

  // From here on this transaction fires no triggers: no realtime notify per event, and
  // no foreign-key checks, which `checkReferences` makes up for at the end.
  await client.query(`SET LOCAL session_replication_role = 'replica'`);
  // The GIN indexes take most of the insert time; a longer pending list batches them.
  await client.query(`SET LOCAL gin_pending_list_limit = '64MB'`);

  const reserve = async (table: string, size: number) => {
    const { rows } = await client.query<{ last: string }>(
      `SELECT setval(pg_get_serial_sequence($1, 'id'), nextval(pg_get_serial_sequence($1, 'id')) + $2) AS last`,
      [table, size],
    );
    const last = Number(rows[0]!.last);
    let next = last - size;
    return () => {
      if (next > last) throw new Error(`Ran out of reserved ids for ${table}`);
      return next++;
    };
  };
  const nextSysId = await reserve('ap_map_system', 5000);
  const nextConnId = await reserve('ap_map_connection', Math.ceil(DAYS * RATE * 600) + 1000);
  const nextSigId = await reserve('ap_map_signature', Math.ceil(DAYS * RATE * 9000) + 5000);
  const nextNoteId = await reserve('ap_map_note', Math.ceil(DAYS * RATE * 30) + 200);

  // --- event output ---

  const placed = new Map<string, { name: string; security: string }>();
  /** Tags as of the last event written. */
  const tagNow = new Map<string, string | null>();
  let pending: Pending[] = [];
  let written = 0;
  function emit<K extends Kind>(
    t: number,
    kind: K,
    by: Pilot | null,
    patch: Patch<K>,
    extras: { prev?: AuditPrev; jumps?: AuditJump[] } = {},
  ) {
    pending.push({ t: Math.min(Math.round(t), NOW), kind, by, patch, ...extras });
  }

  async function flush() {
    if (pending.length === 0) return;
    const batch = pending.sort((a, b) => a.t - b.t);
    pending = [];
    const { rows } = await client.query<{ last: string }>(
      `SELECT setval('ap_map_event_id_seq', nextval('ap_map_event_id_seq') + $1) AS last`,
      [batch.length - 1],
    );
    const firstId = Number(rows[0]!.last) - batch.length + 1;
    const records = batch.map((e, i) => {
      // The same parse, and the same derived columns, as `commitMapEvent`.
      const payload = mapEventPayloadSchema.parse({ kind: e.kind, eventId: firstId + i, ...e.patch });
      if ((payload.kind === 'system.added' || payload.kind === 'system.updated') && payload.tag !== undefined) {
        tagNow.set(payload.id, payload.tag);
      }
      const tagged = auditSystemIds(payload, e.prev).flatMap((id) => {
        const tag = tagNow.get(id);
        return tag ? [[id, tag] as const] : [];
      });
      const tags = tagged.length > 0 ? Object.fromEntries(tagged) : undefined;
      const columns = eventAuditColumns({
        payload, occurredAt: new Date(e.t), prev: e.prev, tags, systems: placed,
      });
      return {
        id: firstId + i,
        character_id: e.by?.id ?? null,
        occurred_at: iso(e.t),
        kind: e.kind,
        payload,
        subject_id: columns?.subjectId == null ? null : Number(columns.subjectId),
        system_ids: columns?.systemIds.map(Number) ?? [],
        changed: columns?.changed ?? [],
        search_text: columns?.searchText ?? null,
        audit: columns && (e.prev || tags || e.jumps) ? { prev: e.prev, tags, jumps: e.jumps } : null,
      };
    });
    await client.query(
      `INSERT INTO ap_map_event (id, map_id, character_id, occurred_at, kind, payload, subject_id, system_ids, changed, search_text, audit)
       SELECT id, $1, character_id, occurred_at, kind, payload, subject_id, system_ids, changed, search_text, audit
       FROM jsonb_to_recordset($2::jsonb) AS t(id bigint, character_id bigint, occurred_at timestamptz, kind text, payload jsonb,
         subject_id bigint, system_ids bigint[], changed text[], search_text text, audit jsonb)`,
      [mapId, JSON.stringify(records)],
    );
    written += batch.length;
  }

  // --- scheduler ---

  type Job = { t: number; n: number; run: (t: number) => void };
  const heap: Job[] = [];
  let jobNo = 0;
  const before = (a: Job, b: Job) => a.t < b.t || (a.t === b.t && a.n < b.n);
  function at(t: number, run: (t: number) => void) {
    if (t > NOW) return;
    heap.push({ t, n: jobNo++, run });
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!before(heap[i]!, heap[up]!)) break;
      [heap[i], heap[up]] = [heap[up]!, heap[i]!];
      i = up;
    }
  }
  function nextJob(): Job | undefined {
    const top = heap[0];
    const last = heap.pop();
    if (!top || !last || heap.length === 0) return top;
    heap[0] = last;
    for (let i = 0; ; ) {
      const l = 2 * i + 1;
      let least = i;
      if (l < heap.length && before(heap[l]!, heap[least]!)) least = l;
      if (l + 1 < heap.length && before(heap[l + 1]!, heap[least]!)) least = l + 1;
      if (least === i) return top;
      [heap[i], heap[least]] = [heap[least]!, heap[i]!];
      i = least;
    }
  }

  /** How busy the group is, 0 to 1: evenings in Europe, fuller at weekends. */
  function activity(t: number): number {
    const d = new Date(t);
    const hour = d.getUTCHours() + d.getUTCMinutes() / 60;
    const evening = Math.exp(-((((hour - 20 + 36) % 24) - 12) ** 2) / 18);
    const us = 0.45 * Math.exp(-((((hour - 2 + 36) % 24) - 12) ** 2) / 10);
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6 ? 1 : 0.75;
    return Math.min(1, (0.12 + 0.88 * evening + us) * weekend);
  }
  /** Repeat something about `perDay` times on an average day, following `activity`. */
  function often(perDay: number, run: (t: number) => void) {
    const peak = perDay * RATE * 2.3;
    const step = (t: number) => {
      if (chance(activity(t))) run(t);
      at(t + gap(peak), step);
    };
    at(START + HOUR + gap(peak), step);
  }

  const accountWeight = accounts.map(() => 0.15 + rnd() ** 2);
  const accountPrime = accounts.map(() => (chance(0.75) ? between(17, 23) : between(0, 5)));
  function pilotAt(t: number): Pilot {
    const hour = (t / HOUR) % 24;
    const account = weighted(
      accounts.map((_, i) => i),
      (i) => {
        const off = Math.abs(((hour - accountPrime[i]! + 36) % 24) - 12);
        return accountWeight[i]! * (off < 3 ? 1 : off < 6 ? 0.4 : 0.06);
      },
    );
    const pilots = accounts[account]!;
    return chance(0.6) ? pilots[0]! : pick(pilots);
  }

  // --- state ---

  const systems = new Map<number, Sys>();
  const visible = new Set<Sys>();
  const conns = new Set<Conn>();
  const notes = new Set<Note>();
  const sigCode = () =>
    `${Array.from({ length: 3 }, () => String.fromCharCode(65 + int(0, 25))).join('')}-${int(100, 999)}`;
  const sid = (s: { id: number }) => String(s.id);
  const otherEnd = (c: Conn, s: Sys) => (c.source === s ? c.target : c.source);
  const liveConns = (s: Sys) => [...s.conns].filter((c) => !c.isDormant);

  function sigBody(s: Sig) {
    return {
      id: sid(s),
      mapSystemId: sid(s.sys),
      mapConnectionId: s.conn ? sid(s.conn) : null,
      sigId: s.sigId,
      groupKey: s.group,
      classKind: s.classKind,
      activityOverride: null,
      typeId: s.hole?.typeId ?? null,
      eolStage: 'none' as const,
      wormholeCode: s.hole?.name ?? null,
      name: s.name,
      description: s.notes,
      expiresAt: iso(s.expiresAt),
      createdAt: iso(s.createdAt),
      updatedAt: iso(s.updatedAt),
      leadsToMapSystemId: s.conn ? sid(otherEnd(s.conn, s.sys)) : null,
    };
  }

  function createSig(t: number, by: Pilot, sys: Sys, from: SpaceSig, hole: Hole | null, conn: Conn | null): Sig {
    const sig: Sig = {
      id: nextSigId(),
      sys,
      conn,
      sigId: from.sigId,
      group: conn || from.progress > 0 ? from.group : null,
      classKind: from.classKind,
      hole,
      name: from.progress > 1 ? from.name : null,
      notes: null,
      createdAt: t,
      updatedAt: t,
      expiresAt: t + SIG_TTL,
    };
    sys.sigs.set(sig.sigId, sig);
    conn?.sigs.add(sig);
    emit(t, 'signature.create', by, sigBody(sig));
    return sig;
  }

  function updateSig(
    t: number,
    by: Pilot,
    sig: Sig,
    change: Partial<Pick<Sig, 'group' | 'hole' | 'name' | 'notes' | 'expiresAt' | 'conn'>>,
  ) {
    const prev: AuditPrev = {};
    const patch: Partial<Patch<'signature.update'>> = {};
    if (change.group !== undefined) {
      prev.group = sig.group;
      patch.groupKey = change.group;
    }
    if (change.hole !== undefined) {
      prev.type = sig.hole?.name ?? null;
      patch.typeId = change.hole?.typeId ?? null;
      patch.wormholeCode = change.hole?.name ?? null;
    }
    if (change.name !== undefined) {
      prev.name = sig.name;
      patch.name = change.name;
    }
    if (change.notes !== undefined) {
      prev.notes = sig.notes;
      patch.description = change.notes;
    }
    if (change.expiresAt !== undefined) {
      prev.lifetime = iso(sig.expiresAt);
      patch.expiresAt = iso(change.expiresAt);
    }
    if (change.conn !== undefined) {
      prev.leads_to = sig.conn ? sid(otherEnd(sig.conn, sig.sys)) : null;
      patch.mapConnectionId = change.conn ? sid(change.conn) : null;
      patch.leadsToMapSystemId = change.conn ? sid(otherEnd(change.conn, sig.sys)) : prev.leads_to;
      sig.conn?.sigs.delete(sig);
      change.conn?.sigs.add(sig);
    }
    Object.assign(sig, change, { updatedAt: t });
    emit(
      t,
      'signature.update',
      by,
      { id: sid(sig), mapSystemId: sid(sig.sys), sigId: sig.sigId, ...patch, updatedAt: iso(t), snapshot: sigBody(sig) },
      { prev },
    );
  }

  function deleteSig(t: number, by: Pilot | null, sig: Sig) {
    sig.sys.sigs.delete(sig.sigId);
    sig.conn?.sigs.delete(sig);
    emit(t, 'signature.delete', by, { id: sid(sig), mapSystemId: sid(sig.sys), sigId: sig.sigId });
  }

  function addSystem(t: number, by: Pilot, u: Universe, near: Sys | null): Sys {
    let sys = systems.get(u.id);
    if (sys?.visible) return sys;
    const place = {
      x: near ? near.x + 260 : 0,
      y: near ? near.y + int(-5, 5) * 90 : 0,
      depth: near ? near.depth + 1 : 0,
    };
    if (!sys) {
      sys = {
        id: nextSysId(), u, visible: true, alias: null, tag: null, intel: null, status: 'unknown',
        locked: false, lockedBy: null, rallyAt: null, ...place, firstAddedAt: t, lastVisibleAt: t,
        updatedAt: t, conns: new Set(), sigs: new Map(), space: [], lastPaste: 0,
      };
      systems.set(u.id, sys);
      placed.set(sid(sys), { name: u.name, security: u.security });
    }
    Object.assign(sys, place, { visible: true, lastVisibleAt: t, updatedAt: t });
    visible.add(sys);
    emit(t, 'system.added', by, {
      id: sid(sys),
      systemId: u.id,
      name: u.name,
      alias: sys.alias,
      tag: sys.tag,
      intelNotes: sys.intel,
      status: sys.status,
      security: u.security,
      trueSec: u.trueSec,
      effect: u.effect,
      regionName: u.region,
      constellationName: u.constellation,
      statics: u.statics.map((s) => ({ label: s.target ?? s.name, typeId: s.typeId })),
      staticTypeIds: u.statics.map((s) => s.typeId),
      tradeHub: null,
      locked: sys.locked,
      lockedByCharacterId: null,
      lockedByName: null,
      rallyAt: null,
      positionX: sys.x,
      positionY: sys.y,
    });
    return sys;
  }

  function editSystem(
    t: number,
    by: Pilot,
    sys: Sys,
    change: Partial<Pick<Sys, 'alias' | 'tag' | 'intel' | 'status' | 'locked' | 'rallyAt'>>,
  ) {
    const prev: AuditPrev = {};
    const patch: Partial<Patch<'system.updated'>> = {};
    if (change.status !== undefined) [prev.status, patch.status] = [sys.status, change.status];
    if (change.alias !== undefined) [prev.alias, patch.alias] = [sys.alias, change.alias];
    if (change.tag !== undefined) [prev.tag, patch.tag] = [sys.tag, change.tag];
    if (change.intel !== undefined) [prev.intel, patch.intelNotes] = [sys.intel, change.intel];
    if (change.locked !== undefined) {
      [prev.locked, patch.locked] = [sys.locked, change.locked];
      patch.lockedByCharacterId = change.locked ? by.id : null;
      patch.lockedByName = change.locked ? by.name : null;
      sys.lockedBy = change.locked ? by : null;
    }
    if (change.rallyAt !== undefined) {
      prev.rally = sys.rallyAt === null ? null : iso(sys.rallyAt);
      patch.rallyAt = change.rallyAt === null ? null : iso(change.rallyAt);
    }
    Object.assign(sys, change, { updatedAt: t });
    emit(t, 'system.updated', by, { id: sid(sys), ...patch }, { prev });
  }

  function drag(t: number, by: Pilot, sys: Sys) {
    sys.x += int(-6, 6) * 10;
    sys.y += int(-6, 6) * 10;
    emit(t, 'system.updated', by, { id: sid(sys), positionX: sys.x, positionY: sys.y });
  }

  function removeSystem(t: number, by: Pilot, sys: Sys) {
    for (const c of [...sys.conns]) {
      if (c.scope === 'wh') c.isDormant = true;
      else deleteConn(t - 2, by, c, 'manual_removed');
    }
    Object.assign(sys, { visible: false, lastVisibleAt: t, updatedAt: t });
    visible.delete(sys);
    emit(t, 'system.removed', by, { id: sid(sys) });
  }

  function createConn(
    t: number,
    by: Pilot,
    source: Sys,
    target: Sys,
    scope: Conn['scope'],
    realSize: WhJumpMass = 'l',
  ): Conn {
    const conn: Conn = {
      id: nextConnId(), source, target, scope, mass: 'fresh', size: null, realSize, eol: 'none',
      eolAt: null, eolSource: null, rolling: false, preserve: false, isStatic: false,
      bubbled: { source: false, target: false }, bornAt: t, aliveAt: t, updatedAt: t, isDormant: false,
      isDead: false, isProtected: false, hole: null, used: 0, jumps: [], sigs: new Set(),
    };
    conns.add(conn);
    source.conns.add(conn);
    target.conns.add(conn);
    emit(t, 'connection.create', by, {
      id: sid(conn), source: sid(source), target: sid(target), scope, massStatus: 'fresh',
      jumpMassClass: null, eolStage: 'none', preserveMass: false, isRolling: false, isStatic: false,
      sourceBubbled: false, targetBubbled: false, eolAt: null, createdAt: iso(t), eolSource: null,
    });
    return conn;
  }

  function editConn(
    t: number,
    by: Pilot | null,
    conn: Conn,
    change: Partial<Pick<Conn, 'mass' | 'size' | 'eol' | 'rolling' | 'preserve' | 'isStatic'>> & {
      bubble?: Partial<Conn['bubbled']>;
    },
  ) {
    const prev: AuditPrev = {};
    const patch: Partial<Patch<'connection.update'>> = {};
    const { bubble, ...fields } = change;
    if (change.mass !== undefined) [prev.mass, patch.massStatus] = [conn.mass, change.mass];
    if (change.size !== undefined) [prev.size, patch.jumpMassClass] = [conn.size, change.size];
    if (change.rolling !== undefined) [prev.rolling, patch.isRolling] = [conn.rolling, change.rolling];
    if (change.preserve !== undefined) [prev.preserve_mass, patch.preserveMass] = [conn.preserve, change.preserve];
    if (change.isStatic !== undefined) [prev.static, patch.isStatic] = [conn.isStatic, change.isStatic];
    if (change.eol !== undefined) {
      [prev.eol, patch.eolStage] = [conn.eol, change.eol];
      conn.eolAt = change.eol === 'none' ? null : t;
      conn.eolSource = by ? 'observed' : 'auto';
      patch.eolAt = conn.eolAt === null ? null : iso(conn.eolAt);
      patch.eolSource = conn.eolSource;
    }
    if (bubble) {
      prev.bubble = {};
      if (bubble.source !== undefined) [prev.bubble.source, patch.sourceBubbled] = [conn.bubbled.source, bubble.source];
      if (bubble.target !== undefined) [prev.bubble.target, patch.targetBubbled] = [conn.bubbled.target, bubble.target];
      Object.assign(conn.bubbled, bubble);
    }
    Object.assign(conn, fields, { updatedAt: t });
    if (by) conn.aliveAt = t;
    emit(
      t,
      'connection.update',
      by,
      { id: sid(conn), ...patch, source: sid(conn.source), target: sid(conn.target) },
      { prev },
    );
  }

  function deleteConn(t: number, by: Pilot | null, conn: Conn, cause: ConnectionDeathCause) {
    conn.isDead = true;
    conns.delete(conn);
    conn.source.conns.delete(conn);
    conn.target.conns.delete(conn);
    // Linked signatures go with the connection, without an event of their own.
    for (const sig of conn.sigs) sig.sys.sigs.delete(sig.sigId);
    for (const end of [conn.source, conn.target]) end.space = end.space.filter((s) => s.conn !== conn);
    emit(
      t,
      'connection.delete',
      by,
      {
        id: sid(conn), source: sid(conn.source), target: sid(conn.target), cause,
        bornAt: iso(conn.bornAt), lastAliveAt: iso(conn.aliveAt), scope: conn.scope,
        massStatus: conn.mass, isRolling: conn.rolling, isStatic: conn.isStatic, eolStage: conn.eol,
        eolAt: conn.eolAt === null ? null : iso(conn.eolAt), eolSource: conn.eolSource,
        wasDormant: conn.isDormant, wormholeCode: conn.hole?.name ?? null,
      },
      { jumps: conn.jumps.slice(-500).reverse() },
    );
    if (!conn.isDormant) at(t + between(1, 25) * MIN, pruneChain);
  }

  /** Take systems that no longer hang on Home off the map, the way a tidy scout does. */
  function pruneChain(t: number) {
    const reached = new Set<Sys>([home]);
    for (const s of reached) for (const c of liveConns(s)) reached.add(otherEnd(c, s));
    const by = pilotAt(t);
    let tick = t;
    for (const s of [...visible]) {
      if (reached.has(s) || s.locked || !chance(0.9)) continue;
      removeSystem((tick += between(40, 400)), by, s);
    }
  }

  // --- what pilots do ---

  function growSpace(sys: Sys, t: number) {
    const hours = sys.lastPaste === 0 ? 0 : (t - sys.lastPaste) / HOUR;
    sys.lastPaste = t;
    if (sys.space.length === 0 || hours > 72) {
      sys.space = sys.space.filter((s) => s.conn);
      for (let i = int(4, 15); i > 0; i--) sys.space.push(newSpaceSig());
      return;
    }
    sys.space = sys.space.filter((s) => s.conn || !chance(Math.min(0.6, hours * 0.03)));
    for (let i = Math.floor(Math.min(6, hours * 0.35) * rnd()); i > 0; i--) sys.space.push(newSpaceSig());
  }

  function newSpaceSig(): SpaceSig {
    const isAnomaly = chance(0.3);
    const group = isAnomaly
      ? chance(0.6) ? 'combat' : 'ore'
      : weighted(
          ['gas', 'relic', 'data', 'wormhole', 'combat', 'ghost'] as const,
          (g) => ({ gas: 28, relic: 20, data: 22, wormhole: 20, combat: 8, ghost: 2 })[g],
        );
    return {
      sigId: sigCode(),
      group,
      name: group === 'wormhole' ? null : pick(SITES[group]),
      classKind: isAnomaly ? 'anomaly' : 'signature',
      progress: isAnomaly ? 2 : 0,
      conn: null,
    };
  }

  function paste(t: number, by: Pilot, sys: Sys, isCleaning = chance(0.55)) {
    growSpace(sys, t);
    let tick = t;
    const step = () => (tick += between(1, 6));
    for (const s of sys.space) {
      if (s.progress < 2 && chance(0.45)) s.progress = (s.progress + 1) as 1 | 2;
      const row = sys.sigs.get(s.sigId);
      if (!row) {
        createSig(step(), by, sys, s, null, null);
        continue;
      }
      updateSig(step(), by, row, {
        expiresAt: Math.round(t) + SIG_TTL,
        ...(s.progress > 0 && row.group === null ? { group: s.group } : {}),
        ...(s.progress > 1 && !row.name && s.name ? { name: s.name } : {}),
      });
    }
    if (!isCleaning) return;
    const inSpace = new Set(sys.space.map((s) => s.sigId));
    for (const row of [...sys.sigs.values()]) if (!row.conn && !inSpace.has(row.sigId)) deleteSig(step(), by, row);
  }

  function linkSig(t: number, by: Pilot, conn: Conn, sys: Sys, hole: Hole | null, sigId?: string) {
    const open = [...sys.sigs.values()].find((s) => !s.conn && !s.hole && s.group === 'wormhole');
    if (open && !sigId) {
      const inSpace = sys.space.find((s) => s.sigId === open.sigId);
      if (inSpace) inSpace.conn = conn;
      updateSig(t, by, open, { hole, conn });
      return;
    }
    const s: SpaceSig = { ...newSpaceSig(), group: 'wormhole', name: null, classKind: 'signature', progress: 1, conn };
    if (sigId) s.sigId = sigId;
    sys.space.push(s);
    createSig(t, by, sys, s, hole, conn);
  }

  function jump(t: number, by: Pilot, conn: Conn, ships: [number, number][]) {
    const [shipType, mass] = pick(ships);
    conn.jumps.push({ c: String(by.id), s: shipType, m: mass, t: iso(t) });
    conn.used += mass;
    conn.aliveAt = t;
    const share = conn.used / HOLE_TOTAL[conn.realSize];
    const next = share > 0.9 ? 'critical' : share > 0.5 ? 'reduced' : 'fresh';
    if (next !== conn.mass && chance(0.8)) editConn(t + between(4, 60) * SEC, by, conn, { mass: next });
  }

  function shipsFor(conn: Conn): [number, number][] {
    if (conn.realSize === 's' || chance(0.45)) return SCOUTS;
    return conn.realSize === 'm' || chance(0.85) ? CRUISERS : HEAVIES;
  }

  /** Run `act` unless the connection is gone or off the map by then. */
  const onConn = (conn: Conn, t: number, act: (t: number) => void) =>
    at(t, (now) => {
      if (!conn.isDead && !conn.isDormant) act(now);
    });

  function scheduleFate(conn: Conn, fate: Fate, life: number) {
    const end = conn.bornAt + life;
    if (fate === 'rolled') {
      const start = end - between(6, 18) * MIN;
      const crew = pilotAt(end);
      onConn(conn, start, (t) => editConn(t, crew, conn, { rolling: true }));
      for (let i = int(4, 9); i > 0; i--) {
        onConn(conn, between(start + MIN, end - MIN), (t) => jump(t, chance(0.6) ? crew : pilotAt(t), conn, HEAVIES));
      }
      onConn(conn, end, (t) => {
        if (conn.mass !== 'critical') editConn(t - 40 * SEC, crew, conn, { mass: 'critical' });
        deleteConn(t, crew, conn, 'rolled');
      });
    } else if (fate === 'by_hand') {
      onConn(conn, end, (t) => deleteConn(t, pilotAt(t), conn, 'manual_removed'));
    } else if (fate === 'orphaned') {
      onConn(conn, end, (t) => {
        const by = pilotAt(t);
        for (const sig of [...conn.sigs]) if (sig.sys === conn.source) deleteSig(t, by, sig);
        deleteConn(t + 3, by, conn, 'sig_orphaned');
      });
    } else if (fate === 'eol') {
      onConn(conn, end - EOL_REAP, (t) => {
        editConn(t, chance(0.5) ? pilotAt(t) : null, conn, { eol: 'eol' });
        if (chance(0.35)) {
          onConn(conn, t + between(1, 3) * HOUR, (later) => {
            editConn(later, pilotAt(later), conn, { eol: 'critical' });
            at(later + CRITICAL_REAP, reap);
          });
        }
      });
      const reap = (t: number) => {
        if (!conn.isDead && conn.eol !== 'none') deleteConn(t, null, conn, 'eol_reaped');
      };
      at(end, reap);
    }
  }

  function openHole(
    t: number,
    opts: { source?: Sys; target?: Universe; fate?: Fate; life?: number; jumps?: number; size?: WhJumpMass; sigId?: string; by?: Pilot } = {},
  ): Conn | null {
    const by = opts.by ?? pilotAt(t);
    const source =
      opts.source ??
      (chance(0.35)
        ? home
        : weighted([...visible], (s) => (s.depth < 7 && liveConns(s).length < 5 ? 1 / (1 + s.depth) : 0.001)));
    const isStatic = source.u.statics.length > 0 && chance(0.55);
    const hole = isStatic ? pick(source.u.statics) : k162;
    const cls = isStatic && hole?.target && byClass.has(hole.target)
      ? hole.target
      : weighted(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'H', 'L', '0.0'], (c) => ({ C5: 4, C3: 3, C2: 3 })[c] ?? 1.5);
    const target = opts.target ?? pick(byClass.get(cls)!);
    if (systems.get(target.id)?.visible || target === source.u) return null;

    const size = opts.size ?? weighted(['s', 'm', 'l', 'xl'] as const, (s) => ({ s: 12, m: 15, l: 55, xl: 18 })[s]);
    const sys = addSystem(t, by, target, source);
    const conn = createConn(t + between(3, 30), by, source, sys, 'wh', size);
    conn.hole = hole;
    jump(t, by, conn, SCOUTS);

    onConn(conn, t + between(15, 120) * SEC, (now) => {
      linkSig(now, by, conn, source, hole, opts.sigId);
      if (chance(0.7)) editConn(now + 15, by, conn, { size });
      if (isStatic && source === home) editConn(now + between(2, 9) * SEC, by, conn, { isStatic: true });
    });
    onConn(conn, t + between(40, 240) * SEC, (now) => {
      paste(now, by, sys, true);
      if (chance(0.6)) onConn(conn, now + between(5, 40) * SEC, (later) => linkSig(later, by, conn, sys, k162));
    });
    if (chance(0.6)) onConn(conn, t + between(4, 14) * MIN, (now) => paste(now, by, sys));
    for (let i = int(1, 4); i > 0; i--) at(t + between(5, 90) * SEC, (now) => sys.visible && drag(now, by, sys));
    at(t + between(1, 6) * MIN, (now) => {
      if (!sys.visible) return;
      const tag = String.fromCharCode(65 + int(0, 25)) + (chance(0.4) ? int(1, 9) : '');
      if (chance(0.65) && tag !== sys.tag) editSystem(now, by, sys, { tag });
      if (chance(0.7)) {
        const status = weighted(['empty', 'occupied', 'hostile', 'friendly', 'unscanned'] as const, (s) => ({ empty: 40, occupied: 30, hostile: 15, friendly: 5, unscanned: 10 })[s]);
        if (status !== sys.status) editSystem(now + between(2, 20) * SEC, by, sys, { status });
      }
      if (chance(0.15)) editSystem(now + between(30, 90) * SEC, by, sys, { intel: pick(INTEL) });
      if (chance(0.15)) editSystem(now + between(20, 60) * SEC, by, sys, { alias: pick(ALIASES) });
    });

    const fate =
      opts.fate ??
      weighted(['rolled', 'by_hand', 'eol', 'expired', 'orphaned'] as const, (f) => ({ rolled: 34, by_hand: 22, eol: 26, expired: 8, orphaned: 10 })[f]);
    const life =
      opts.life ??
      (fate === 'eol' ? between(6, 46) * HOUR : chance(0.7) ? between(0.3, 4) * HOUR : between(4, 20) * HOUR);
    const jumps = opts.jumps ?? Math.floor(rnd() ** 2 * 26);
    for (let i = 0; i < jumps; i++) {
      onConn(conn, t + between(2 * MIN, Math.max(3 * MIN, life - 20 * MIN)), (now) => jump(now, pilotAt(now), conn, shipsFor(conn)));
    }
    if (chance(0.06)) onConn(conn, t + between(0.2, 0.5) * life, (now) => editConn(now, pilotAt(now), conn, { bubble: { target: true } }));
    if (chance(0.05)) onConn(conn, t + between(0.2, 0.5) * life, (now) => editConn(now, pilotAt(now), conn, { preserve: true }));
    scheduleFate(conn, fate, life);
    // Nothing outlives the sweep, whether on the map or dormant.
    at(t + WH_MAX_LIFE, (now) => {
      if (!conn.isDead) deleteConn(now, null, conn, 'expired_swept');
    });
    return conn;
  }

  /** A stargate to the next system over, a jump bridge, or an abyssal trace. */
  function openOtherLink(t: number) {
    const source = [...visible].filter((s) => gates.has(s.u.id));
    if (source.length === 0) return;
    const from = pick(source);
    const scope = weighted(['stargate', 'abyssal', 'jumpbridge'] as const, (s) => ({ stargate: 8, abyssal: 2, jumpbridge: 1 })[s]);
    const to = scope === 'stargate' ? universeById.get(pick(gates.get(from.u.id)!)) : pick(byClass.get('0.0')!);
    if (!to || systems.get(to.id)?.visible) return;
    const by = pilotAt(t);
    const sys = addSystem(t, by, to, from);
    const conn = createConn(t + 12, by, from, sys, scope);
    onConn(conn, t + between(1, 12) * HOUR, (now) => deleteConn(now, pilotAt(now), conn, 'manual_removed'));
  }

  function createNote(t: number, by: Pilot, title: string, body: string | null, severity: Note['severity']): Note {
    const note: Note = {
      id: nextNoteId(), title, body, severity, locked: false, x: int(-80, 20) * 10, y: int(-60, 60) * 10,
      by, editedBy: by, createdAt: t, updatedAt: t, isDead: false,
    };
    notes.add(note);
    emit(t, 'note.created', by, {
      id: sid(note), title, content: body, severity, locked: false, positionX: note.x, positionY: note.y,
      createdByCharacterId: by.id, createdByName: by.name, lastEditedByCharacterId: by.id,
      lastEditedByName: by.name, createdAt: iso(t), updatedAt: iso(t),
    });
    return note;
  }

  function editNote(t: number, by: Pilot, note: Note, change: Partial<Pick<Note, 'title' | 'body' | 'severity' | 'locked'>>) {
    const prev: AuditPrev = {};
    const patch: Partial<Patch<'note.updated'>> = {};
    if (change.title !== undefined) prev.title = note.title;
    if (change.body !== undefined) [prev.body, patch.content] = [note.body, change.body];
    if (change.severity !== undefined) [prev.severity, patch.severity] = [note.severity, change.severity];
    if (change.locked !== undefined) [prev.locked, patch.locked] = [note.locked, change.locked];
    Object.assign(note, change, { updatedAt: t, editedBy: by });
    emit(
      t,
      'note.updated',
      by,
      { id: sid(note), title: note.title, ...patch, lastEditedByCharacterId: by.id, lastEditedByName: by.name, updatedAt: iso(t) },
      { prev },
    );
  }

  function deleteNote(t: number, by: Pilot, note: Note) {
    note.isDead = true;
    notes.delete(note);
    emit(t, 'note.deleted', by, { id: sid(note), title: note.title });
  }

  // --- the story ---

  emit(START, 'map.create', adminPilot, { id: mapId, name: 'Audit Demo (draft)', scope: 'all', type: 'corp' });
  emit(START + 2 * MIN, 'map.update', adminPilot, { id: mapId, name: MAP_NAME }, { prev: { name: 'Audit Demo (draft)' } });
  const home = addSystem(START + 3 * MIN, adminPilot, homeUniverse, null);
  editSystem(START + 4 * MIN, adminPilot, home, { alias: 'Home', tag: 'HQ', status: 'friendly' });
  editSystem(START + 5 * MIN, adminPilot, home, { locked: true });
  const roleIds = ROLES.map((_, i) => String(900_001 + i));
  ROLES.forEach((roleName, i) =>
    emit(START + (6 + i) * MIN, 'access.granted', adminPilot, {
      roleId: roleIds[i]!, roleName, capability: i === 0 ? 'audit_view' : 'settings_manage',
    }),
  );

  const evacNote = createNote(START + 20 * MIN, adminPilot, 'Evac plan', NOTE_BODIES[0]!, 'red');

  often(185, (t) => openHole(t));
  often(7, openOtherLink);
  often(210, (t) => paste(t, pilotAt(t), chance(0.25) ? home : pick([...visible])));
  often(330, (t) => drag(t, pilotAt(t), pick([...visible])));
  often(28, (t) => {
    const sys = pick([...visible]);
    const sig = pick([...sys.sigs.values()]);
    if (sig) updateSig(t, pilotAt(t), sig, chance(0.6) ? { notes: pick(SIG_NOTES) } : { expiresAt: Math.round(t) + SIG_TTL });
  });
  often(24, (t) => {
    const sig = pick([...pick([...visible]).sigs.values()]);
    if (sig && !sig.conn) deleteSig(t, pilotAt(t), sig);
  });
  often(14, (t) => {
    const sys = pick([...visible]);
    if (sys === home) return;
    const by = pilotAt(t);
    const draw = rnd();
    if (draw < 0.4) editSystem(t, by, sys, { intel: pick(INTEL) });
    else if (draw < 0.7) editSystem(t, by, sys, { status: pick((['hostile', 'occupied', 'empty', 'friendly'] as const).filter((s) => s !== sys.status)) });
    else if (draw < 0.85) editSystem(t, by, sys, { alias: sys.alias ? null : pick(ALIASES) });
    else {
      editSystem(t, by, sys, { locked: true });
      at(t + between(1, 9) * HOUR, (now) => sys.locked && editSystem(now, pilotAt(now), sys, { locked: false }));
    }
  });
  often(2, (t) => {
    const sys = pick([...visible]);
    if (sys.rallyAt !== null) return;
    editSystem(t, pilotAt(t), sys, { rallyAt: Math.round(t) });
    at(t + between(10, 90) * MIN, (now) => editSystem(now, pilotAt(now), sys, { rallyAt: null }));
  });
  often(5, (t) => {
    const by = pilotAt(t);
    const note = createNote(t, by, 'New note', null, 'neutral');
    at(t + between(8, 30) * SEC, (now) => editNote(now, by, note, { title: pick(NOTE_TITLES) }));
    at(t + between(40, 120) * SEC, (now) => editNote(now, by, note, { body: pick(NOTE_BODIES), severity: pick(['green', 'yellow', 'red'] as const) }));
    at(t + between(2, 70) * HOUR, (now) => !note.isDead && deleteNote(now, pilotAt(now), note));
  });
  often(0.6, (t) => {
    const by = pilotAt(t);
    if (!evacNote.isDead) editNote(t, by, evacNote, { body: pick(NOTE_BODIES.filter((b) => b !== evacNote.body)) });
  });
  const settings = { deleteExpiredConnections: true, deleteEolConnections: true, autoEolConnections: true, trackAbyssalJumps: true };
  let shareNo = 0;
  let tokenNo = 0;
  let areNotesShared = false;
  often(0.5, (t) => {
    const draw = rnd();
    if (draw < 0.25) {
      // One setting off and back on, so the map's row still says what the log says.
      const key = pick(Object.keys(settings) as (keyof typeof settings)[]);
      const off = { ...settings, [key]: false };
      emit(t, 'map.update', adminPilot, { id: mapId, ...off }, { prev: { settings: { ...settings } } });
      emit(t + 40 * SEC, 'map.update', adminPilot, { id: mapId, ...settings }, { prev: { settings: off } });
    } else if (draw < 0.55) {
      const share = { shareId: String(900_000 + ++shareNo), label: pick(['Allies op', 'Stream overlay', 'Recruit tour', 'Coalition fleet']) };
      emit(t, 'share.created', adminPilot, {
        ...share, presenceMode: pick(['none', 'anonymous', 'full'] as const), showSignatures: chance(0.5),
        showConnectionSigIds: chance(0.3), showBubbles: chance(0.5), expiresAt: chance(0.6) ? iso(t + 7 * DAY) : null,
      });
      at(t + between(2, 60) * HOUR, (now) => emit(now, 'share.revoked', adminPilot, share));
    } else if (draw < 0.75) {
      const grant = pick(ROLES.map((roleName, i) => ({ roleName, roleId: roleIds[i]! })));
      const capability = pick(['webhooks_manage', 'map_export', 'share_manage'] as const);
      emit(t, 'access.granted', adminPilot, { ...grant, capability });
      at(t + between(1, 12) * DAY, (now) => emit(now, 'access.revoked', adminPilot, { ...grant, capability }));
    } else if (draw < 0.85) {
      emit(t, 'api.scopes_changed', adminPilot, areNotesShared ? { added: [], removed: ['notes'] } : { added: ['notes'], removed: [] });
      areNotesShared = !areNotesShared;
    } else {
      const token = { tokenId: String(900_000 + ++tokenNo), label: pick(['Discord bot', 'Spreadsheet', 'Overlay', 'Home dashboard']) };
      emit(t, 'api.token_created', pilotAt(t), { ...token, scopes: ['map', 'signatures'], expiresAt: null });
      if (chance(0.4)) {
        at(t + 2 * DAY, (now) =>
          emit(now, 'api.token_suspended', null, { ...token, strike: 1, until: iso(now + HOUR) }),
        );
      }
      at(t + between(3, 20) * DAY, (now) => emit(now, 'api.token_revoked', adminPilot, { ...token, reason: 'manager' }));
    }
  });
  emit(START + 30 * MIN, 'api.enabled', adminPilot, { scopes: ['map', 'signatures'] });

  // The signature reaper, every half hour.
  const reapSigs = (t: number) => {
    let tick = t;
    for (const s of systems.values()) {
      for (const sig of [...s.sigs.values()]) if (sig.expiresAt < t) deleteSig((tick += between(2, 9)), null, sig);
    }
    at(t + 30 * MIN, reapSigs);
  };
  at(Math.ceil(START / (30 * MIN)) * 30 * MIN, reapSigs);

  // Something worth finding on the last day.
  const fresh = (cls: string) => pick(byClass.get(cls)!.filter((u) => !systems.get(u.id)?.visible));
  const story: { live?: Conn; rolled?: Conn; note?: Note } = {};
  at(NOW - 26 * HOUR, (t) => {
    story.live = openHole(t, { source: home, target: fresh('H'), fate: 'open', life: 26 * HOUR, jumps: 75, size: 'l', sigId: 'HSX-204' }) ?? undefined;
    if (story.live) story.live.isProtected = true;
  });
  at(NOW - 9.5 * HOUR, (t) => {
    const life = 8 * HOUR;
    const conn = openHole(t, { source: home, target: fresh('C5'), fate: 'rolled', life, jumps: 32, size: 'xl', sigId: 'KTZ-417' });
    if (!conn) return;
    story.rolled = conn;
    conn.isProtected = true;
    onConn(conn, t + 40 * MIN, (now) => editConn(now, pilotAt(now), conn, { preserve: true }));
    onConn(conn, t + 2 * HOUR, (now) => editConn(now, pilotAt(now), conn, { bubble: { target: true } }));
    onConn(conn, t + 3 * HOUR, (now) => editConn(now, pilotAt(now), conn, { bubble: { target: false } }));
    onConn(conn, t + 5.5 * HOUR, (now) => editConn(now, pilotAt(now), conn, { eol: 'eol' }));
    onConn(conn, t + 7.2 * HOUR, (now) => editConn(now, pilotAt(now), conn, { preserve: false }));
  });
  at(NOW - 6 * HOUR, (t) => {
    // One pilot strips the map in under four minutes.
    let tick = t;
    const step = () => (tick += between(2, 7) * SEC);
    const wrecked: Sys[] = [];
    for (const sys of [...visible]) {
      if (wrecked.length >= 22) break;
      if (sys === home || sys.locked || [...sys.conns].some((c) => c.isProtected)) continue;
      for (const sig of [...sys.sigs.values()].filter((s) => !s.conn).slice(0, 2)) deleteSig(step() - SEC, saboteur, sig);
      for (const conn of liveConns(sys).slice(0, 1)) deleteConn(step(), saboteur, conn, 'manual_removed');
      removeSystem(step(), saboteur, sys);
      wrecked.push(sys);
    }
    for (const note of [...notes].slice(0, 3)) if (note !== evacNote) deleteNote(step(), saboteur, note);
    at(t + 25 * MIN, (now) => {
      const by = pilotAt(now);
      wrecked.slice(0, 12).forEach((sys, i) => {
        at(now + i * 9 * SEC, (later) => {
          if (sys.visible) return;
          addSystem(later, by, sys.u, home);
          createConn(later + 20, by, home, sys, 'wh');
        });
      });
    });
  });
  at(NOW - 2 * HOUR, (t) => {
    story.note = createNote(t, pilotAt(t), ';=1+1', 'Formula check: **=SUM(1;1)** and "quotes", plus Żółć → ok', 'yellow');
  });
  for (let i = 12; i > 0; i--) at(NOW - i * MIN - between(0, 50) * SEC, (t) => (i % 4 === 0 ? openHole(t) : paste(t, pilotAt(t), pick([...visible]))));

  // --- run ---

  const startedAt = Date.now();
  let lastReport = startedAt;
  // One batch is inserted while the next is simulated.
  let inserting: Promise<void> = Promise.resolve();
  for (let job = nextJob(); job; job = nextJob()) {
    job.run(job.t);
    if (pending.length >= FLUSH_ROWS) {
      await inserting;
      inserting = flush();
    }
    if (Date.now() - lastReport > 5000) {
      lastReport = Date.now();
      console.log(`${iso(job.t).slice(0, 10)}: ${written.toLocaleString('en-US')} events, ${visible.size} systems on the map`);
    }
  }
  await inserting;
  await flush();

  // --- what is on the map now ---

  const insert = async (table: string, rows: object[]) => {
    for (let i = 0; i < rows.length; i += 2000) {
      const chunk = rows.slice(i, i + 2000);
      const cols = Object.keys(chunk[0]!).join(', ');
      await client.query(
        `INSERT INTO ${table} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,
        [JSON.stringify(chunk)],
      );
    }
  };
  const all = [...systems.values()];
  await insert('ap_map_system', all.map((s) => ({
    id: s.id, map_id: mapId, system_id: s.u.id, visible: s.visible, position_x: s.x, position_y: s.y, alias: s.alias,
    tag: s.tag, status: s.status, intel_notes: s.intel, locked: s.locked, locked_by_character_id: s.lockedBy?.id ?? null,
    rally_at: s.rallyAt === null ? null : iso(s.rallyAt), first_added_at: iso(s.firstAddedAt),
    last_visible_at: iso(s.visible ? NOW : s.lastVisibleAt), updated_at: iso(s.updatedAt),
  })));
  await insert('ap_map_connection', [...conns].map((c) => ({
    id: c.id, map_id: mapId, source_map_system_id: c.source.id, target_map_system_id: c.target.id, scope: c.scope,
    mass_status: c.mass, jump_mass_class: c.size, is_frigate: false, preserve_mass: c.preserve, is_rolling: c.rolling,
    is_static: c.isStatic, source_bubbled: c.bubbled.source, target_bubbled: c.bubbled.target, eol_stage: c.eol,
    eol_at: c.eolAt === null ? null : iso(c.eolAt), eol_source: c.eolSource,
    confirmed_at: c.isDormant ? null : iso(c.aliveAt), created_at: iso(c.bornAt), updated_at: iso(c.updatedAt),
  })));
  await insert('ap_map_signature', all.flatMap((s) => [...s.sigs.values()]).map((s) => ({
    id: s.id, map_system_id: s.sys.id, map_connection_id: s.conn?.id ?? null, sig_id: s.sigId, group_key: s.group,
    class_kind: s.classKind, type_id: s.hole?.typeId ?? null, eol_stage: 'none', name: s.name, description: s.notes,
    created_at: iso(s.createdAt), updated_at: iso(s.updatedAt), expires_at: iso(s.expiresAt),
  })));
  await insert('ap_map_note', [...notes].map((n) => ({
    id: n.id, map_id: mapId, position_x: n.x, position_y: n.y, title: n.title, content: n.body, severity: n.severity,
    locked: n.locked, created_by_character_id: n.by.id, last_edited_by_character_id: n.editedBy.id,
    created_at: iso(n.createdAt), updated_at: iso(n.updatedAt),
  })));
  for (const c of conns) {
    for (let i = 0; i < c.jumps.length; i += 500) {
      await client.query(
        `INSERT INTO ap_map_connection_log (connection_id, character_id, ship_type_id, mass, jumped_at)
         SELECT $1, c, s, m, t FROM jsonb_to_recordset($2::jsonb) AS j(c bigint, s int, m bigint, t timestamptz)`,
        [c.id, JSON.stringify(c.jumps.slice(i, i + 500))],
      );
    }
  }
  await client.query('UPDATE ap_map SET home_map_system_id = $1, api_enabled = true, api_scopes = $2 WHERE id = $3', [
    home.id,
    areNotesShared ? ['map', 'signatures', 'notes'] : ['map', 'signatures'],
    mapId,
  ]);
  await checkReferences(client, mapId);

  const trace = (type: string, e?: { id: number }) => (e ? `/map/${mapId}/audit/trace/${type}/${e.id}` : 'not created this time');
  return [
    `Seeded "${MAP_NAME}" (map ${mapId}): ${written.toLocaleString('en-US')} events over ${DAYS} days in ${Math.round((Date.now() - startedAt) / 1000)}s.`,
    `On the map now: ${visible.size} systems, ${[...conns].filter((c) => !c.isDormant).length} connections, ${notes.size} notes.`,
    `  Log                       /map/${mapId}/audit`,
    `  ${home.u.name} (Home), ${DAYS} days  ${trace('system', home)}`,
    `  Rolled hole, sig KTZ-417  ${trace('connection', story.rolled)}`,
    `  Open hole, sig HSX-204    ${trace('connection', story.live)}`,
    `  Note with ${DAYS} days of edits ${trace('note', evacNote)}`,
    `  Saboteur                  ${SABOTEUR}, ${iso(NOW - 6 * HOUR).slice(0, 16).replace('T', ' ')} EVE`,
  ].join('\n');
}

/** The foreign keys this seed could break, since its inserts skipped the checks. */
async function checkReferences(client: PoolClient, mapId: string) {
  const { rows } = await client.query<{ broken: string }>(
    `SELECT (SELECT count(*) FROM ap_map_event e WHERE map_id = $1 AND character_id IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM ap_character c WHERE c.id = e.character_id))
          + (SELECT count(*) FROM ap_map_system s WHERE map_id = $1
               AND NOT EXISTS (SELECT 1 FROM universe_system u WHERE u.id = s.system_id))
          + (SELECT count(*) FROM ap_map_connection k WHERE map_id = $1
               AND (NOT EXISTS (SELECT 1 FROM ap_map_system s WHERE s.id = k.source_map_system_id)
                 OR NOT EXISTS (SELECT 1 FROM ap_map_system s WHERE s.id = k.target_map_system_id)))
          + (SELECT count(*) FROM ap_map_signature g JOIN ap_map_system s ON s.id = g.map_system_id WHERE s.map_id = $1
               AND ((g.map_connection_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ap_map_connection k WHERE k.id = g.map_connection_id))
                 OR (g.type_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM universe_type y WHERE y.id = g.type_id))))
          + (SELECT count(*) FROM ap_map_connection_log l JOIN ap_map_connection k ON k.id = l.connection_id WHERE k.map_id = $1
               AND NOT EXISTS (SELECT 1 FROM universe_type y WHERE y.id = l.ship_type_id)) AS broken`,
    [mapId],
  );
  if (rows[0]!.broken !== '0') throw new Error(`${rows[0]!.broken} seeded rows point at something that does not exist`);
}

main().catch((err) => {
  console.error('seed-audit-demo failed:', err);
  process.exit(1);
});
