'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMapActiveChar } from '@/components/map/MapActiveCharContext';
import { usePresenceForSystem } from '@/components/map/MapPresenceContext';
import {
  connectionBadges,
  connectionStyle,
  isEolEstimate,
  systemClassColor,
} from '@/components/map/styling';
import { useMassPalette } from '@/lib/massPalettePrefs';
import { ShipClassIcon } from '@/components/icons/ShipClassIcon';
import { ChevronDown, ChevronUp, Flag } from 'lucide-react';
import { connectionExpiredSinceMs, connectionTimeLeftMs } from '@/lib/map/connectionState';
import { formatAgoFromMs, formatRelativeFromMs } from '@/lib/map/relativeTime';
import { parseDscanPaste, shipNameKey } from '@/lib/map/dscanParser';
import { resolveShipClass } from '@/lib/eve/shipClass';
import { fetchScanTypes } from '@/lib/reference/client';
import { pingSystemOnServer, updateSystemOnServer } from '@/lib/map/client';
import { RALLY_UNDERGLOW, UNDERGLOW_PRESETS } from '@/components/map/underglowPresets';
import { cn } from '@/lib/utils';
import { Input } from '../ui/input';
import type {
  MapConnectionEdge,
  MapPresenceEntry,
  MapSystemNode,
  MapViewData,
  ParsedDscanRow,
  ShipClass,
} from '@/types';
import { Button } from '../ui/button';

// Re-tick the EOL countdown on the same cadence as the canvas edge label.
const EOL_TICK_MS = 30_000;

// How long a D-SCAN notice stays on screen.
const NOTICE_TTL_MS = 30_000;

/** System class label: the `C<n>`/sec rating, falling back to trueSec then `?`. */
function classLabel(security: string | null, trueSec: number | null): string {
  if (security) return security;
  if (trueSec != null) return trueSec.toFixed(1);
  return '?';
}

/** The pilot's *custom* hull name, or '' when un-renamed (ESI defaults it to the type). */
function customShipName(p: MapPresenceEntry): string {
  return p.shipName && p.shipName !== p.shipTypeName ? p.shipName : '';
}

export type PilotSortKey = 'name' | 'ship-type' | 'ship-name';
export type PilotSort = { key: PilotSortKey; dir: 'asc' | 'desc' };

function pilotSortValue(p: MapPresenceEntry, key: PilotSortKey): string {
  switch (key) {
    case 'name':
      return p.characterName;
    case 'ship-type':
      return p.shipTypeName ?? '';
    case 'ship-name':
      return customShipName(p);
  }
}

function comparePilots(a: MapPresenceEntry, b: MapPresenceEntry, sort: PilotSort): number {
  const av = pilotSortValue(a, sort.key);
  const bv = pilotSortValue(b, sort.key);
  // Blank values always sink to the bottom regardless of direction.
  if (av === '' && bv !== '') return 1;
  if (bv === '' && av !== '') return -1;
  const base = av.localeCompare(bv) || a.characterName.localeCompare(b.characterName);
  return sort.dir === 'asc' ? base : -base;
}

// Live EOL indicator for one connection, mirroring ConnectionEdge's hook. Null
// for non-decaying / non-WH connections. `eol`/`critical` count down to nominal
// expiry; the manual `expired` stage counts up ("expired 3h ago").
function useEolCountdown(c: MapConnectionEdge): string | null {
  const isEol = c.eolStage !== 'none';
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!isEol) return;
    const id = setInterval(() => setNow(Date.now()), EOL_TICK_MS);
    return () => clearInterval(id);
  }, [isEol]);
  if (!isEol) return null;
  if (c.eolStage === 'expired') {
    const since = connectionExpiredSinceMs(c, now);
    return since === null ? null : `expired ${formatAgoFromMs(since)}`;
  }
  const ms = connectionTimeLeftMs(c, now);
  if (ms === null) return null;
  return formatRelativeFromMs(ms);
}

function Header({
  node,
  fallback,
  mapId,
}: {
  node: MapSystemNode | null;
  fallback: MapPresenceEntry | null;
  mapId: string;
}) {
  const security = node ? node.security : (fallback?.systemSecurity ?? null);
  const trueSec = node ? node.trueSec : (fallback?.systemTrueSec ?? null);
  const name = node ? (node.alias ?? node.name) : (fallback?.systemName ?? 'Unknown system');
  const tag = node?.tag ?? null;
  const color = systemClassColor(security);
  const [pinging, setPinging] = useState(false);
  const [togglingRally, setTogglingRally] = useState(false);

  async function handlePing() {
    if (!node || pinging) return;
    setPinging(true);
    await pingSystemOnServer({ mapId, mapSystemId: node.id });
    setPinging(false);
  }

  async function handleRally(e: React.MouseEvent) {
    if (!node || togglingRally) return;

    const isStartingRallyPoint = !node.rallyAt;
    const triggerEasterEgg = isStartingRallyPoint && e.shiftKey;
    if (triggerEasterEgg) {
      // Alaaaaarm! Alaaaarm...
      new Audio('/sounds/rally.mp3').play();
    }

    setTogglingRally(true);

    await updateSystemOnServer({
      mapId,
      mapSystemId: node.id,
      patch: { rallyAt: isStartingRallyPoint ? new Date().toISOString() : null },
    });

    setTogglingRally(false);
  }

  return (
    <div className="flex items-center gap-2 border-b border-foreground/10 pb-1.5">
      <span className="font-mono text-xl font-bold leading-none" style={{ color }}>
        {classLabel(security, trueSec)}
      </span>
      {tag && (
        <span className="font-mono text-xl font-bold leading-none" style={{ color }}>
          {tag}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{name}</span>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Button
          variant="outline"
          className="h-6 px-1.5 text-[10px]"
          size="sm"
          disabled={!node || pinging}
          style={{ borderColor: UNDERGLOW_PRESETS.ping.color }}
          onClick={() => void handlePing()}
        >
          Ping
        </Button>
        <Button
          variant="outline"
          className="h-6 px-1.5 text-[10px]"
          size="sm"
          disabled={!node || togglingRally}
          style={{ borderColor: RALLY_UNDERGLOW.color }}
          onClick={(e) => void handleRally(e)}
        >
          <Flag className="size-3" /> Rally
        </Button>
      </div>
    </div>
  );
}

/**
 * `text` with every occurrence of `needle` marked, so a hit is visible in the
 * cell that produced it. Case-insensitive, to match how the search compares.
 * Renders the text untouched when there is no needle.
 */
export function Highlight({ text, needle }: { text: string; needle?: string }) {
  if (!needle) return <>{text}</>;
  const haystack = text.toLowerCase();
  const target = needle.toLowerCase();
  // Hits are found in the lowercased copy and sliced out of the original, which
  // holds only while the two line up. Lowercasing is not length-preserving for
  // every character (U+0130 yields two), and one such character would shift
  // every boundary after it.
  if (haystack.length !== text.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  for (let hit = haystack.indexOf(target); hit !== -1; hit = haystack.indexOf(target, at)) {
    if (hit > at) parts.push(text.slice(at, hit));
    parts.push(
      <mark key={hit} className="rounded-[2px] bg-amber-400/30 text-inherit">
        {text.slice(hit, hit + target.length)}
      </mark>,
    );
    at = hit + target.length;
  }
  if (parts.length === 0) return <>{text}</>;
  return (
    <>
      {parts}
      {text.slice(at)}
    </>
  );
}

function PilotCells({ p, highlight }: { p: MapPresenceEntry; highlight?: string }) {
  const shipName = customShipName(p);
  return (
    <>
      <td className="truncate py-0.5 pr-1 text-muted-foreground">
        <Highlight text={p.characterName} needle={highlight} />
      </td>
      <td className="truncate py-0.5 pr-1">
        {shipName ? <Highlight text={shipName} needle={highlight} /> : '—'}
      </td>
      <td className="py-0.5 pr-1">
        <ShipClassIcon shipClass={p.shipClass} />
      </td>
      <td className="truncate py-0.5 text-emerald-400">
        {p.shipTypeName === null ? '—' : <Highlight text={p.shipTypeName} needle={highlight} />}
      </td>
    </>
  );
}

/** Whether the last D-Scan listed this pilot in the hull the roster still shows them in. */
function scannedInCurrentHull(
  scannedHullByChar: ReadonlyMap<number, number>,
  p: MapPresenceEntry,
): boolean {
  return scannedHullByChar.get(p.characterId) === p.shipTypeId;
}

/**
 * The pilot table's row order: pilots the last D-Scan resolved in their
 * current hull lead, then the ones the typed query matches, then everyone
 * else; the column sort orders within each tier. A pilot both scanned and
 * typed for sits first of all.
 */
export function orderPilots(
  others: readonly MapPresenceEntry[],
  needle: string,
  scannedHullByChar: ReadonlyMap<number, number>,
  sort: PilotSort,
): MapPresenceEntry[] {
  const rank = new Map(
    others.map((p) => [
      p.characterId,
      {
        hit: needle && pilotMatchesQuery(p, needle) ? 1 : 0,
        scanned: scannedInCurrentHull(scannedHullByChar, p) ? 1 : 0,
      },
    ]),
  );
  const none = { hit: 0, scanned: 0 };
  return [...others].sort((a, b) => {
    const ra = rank.get(a.characterId) ?? none;
    const rb = rank.get(b.characterId) ?? none;
    return rb.scanned - ra.scanned || rb.hit - ra.hit || comparePilots(a, b, sort);
  });
}

function Pilots({
  others,
  dscan,
  highlight,
}: {
  others: readonly MapPresenceEntry[];
  dscan: DscanResult | null;
  highlight: string;
}) {
  const [sort, setSort] = useState<PilotSort>({ key: 'ship-type', dir: 'asc' });
  const needle = highlight.toLowerCase();
  const enemies = dscan?.enemies ?? NO_ENEMIES;
  const scannedHullByChar = dscan?.scannedHullByChar ?? NO_SCANNED_HULLS;

  const onSort = (key: PilotSortKey) =>
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    );

  const sorted = useMemo(
    () => orderPilots(others, needle, scannedHullByChar, sort),
    [others, sort, needle, scannedHullByChar],
  );

  if (others.length === 0 && enemies.length === 0) {
    return <div className="text-[11px] italic text-muted-foreground">Alone in system</div>;
  }

  const COLS: { key: PilotSortKey; label: string; columnSpan?: number }[] = [
    { key: 'name', label: 'Pilot' },
    { key: 'ship-name', label: 'Name' },
    { key: 'ship-type', label: 'Type', columnSpan: 2 },
  ];

  return (
    <table className="w-full table-fixed text-xs">
      <colgroup>
        <col className="w-[38%]" />
        <col className="w-[38%]" />
        <col className="w-5" />
        <col />
      </colgroup>
      <thead className="text-[10px] uppercase text-muted-foreground">
        <tr>
          {COLS.map(({ key, label, columnSpan }) => {
            const active = sort.key === key;
            return (
              <th key={key} colSpan={columnSpan} className="pb-1 text-left font-medium">
                <button
                  type="button"
                  onClick={() => onSort(key)}
                  className="flex w-full items-center gap-1 transition-colors hover:text-foreground"
                >
                  {label}
                  {active &&
                    (sort.dir === 'asc' ? (
                      <ChevronUp className="size-3" aria-hidden />
                    ) : (
                      <ChevronDown className="size-3" aria-hidden />
                    ))}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {enemies.map((ship) => (
          <tr key={ship.key} className="border-t border-foreground/10">
            <EnemyCells ship={ship} highlight={needle ? highlight : undefined} />
          </tr>
        ))}
        {sorted.map((p) => (
          <tr
            key={p.characterId}
            className={cn(
              'border-t border-foreground/10',
              scannedInCurrentHull(scannedHullByChar, p) && 'bg-emerald-900/50',
            )}
          >
            <PilotCells p={p} highlight={needle ? highlight : undefined} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A D-Scanned hull nobody on the roster is flying, pinned atop the pilot list. */
type EnemyShip = { key: string; name: string; typeName: string; shipClass: ShipClass | null };

/**
 * One pasted scan: the hulls nobody on the roster flies, and for each pilot in
 * the table the scan resolved, the hull type it listed them in.
 */
type DscanResult = {
  enemies: readonly EnemyShip[];
  scannedHullByChar: ReadonlyMap<number, number>;
};

// Stable fallbacks so the table's memo does not re-run for want of a scan.
const NO_ENEMIES: readonly EnemyShip[] = [];
const NO_SCANNED_HULLS: ReadonlyMap<number, number> = new Map();

// The Pilot column is the literal "Unknown pilot", not scanned text, so it is
// not searchable and a query is never marked in it.
function enemyMatchesQuery(ship: EnemyShip, needle: string): boolean {
  return ship.name.toLowerCase().includes(needle) || ship.typeName.toLowerCase().includes(needle);
}

function EnemyCells({ ship, highlight }: { ship: EnemyShip; highlight?: string }) {
  return (
    <>
      <td className="truncate py-0.5 pr-1 text-red-400">Unknown pilot</td>
      <td className="truncate py-0.5 pr-1 text-red-400">
        <Highlight text={ship.name} needle={highlight} />
      </td>
      <td className="py-0.5 pr-1">
        {ship.shipClass && <ShipClassIcon shipClass={ship.shipClass} />}
      </td>
      <td className="truncate py-0.5 text-red-400">
        <Highlight text={ship.typeName} needle={highlight} />
      </td>
    </>
  );
}

/**
 * The roster entry a D-Scan row names, or null when nobody in the list flies it.
 * The hull type id must match, plus either the exact ship name (a renamed hull)
 * or the pilot's name appearing inside it (the client's default `<Pilot>'s
 * <Type>` naming) — same ship, same pilot.
 */
export function matchDscanRow(
  row: ParsedDscanRow,
  roster: readonly MapPresenceEntry[],
): MapPresenceEntry | null {
  const name = shipNameKey(row.name);
  const onHull = roster.filter((p) => p.shipTypeId === row.typeId);

  // ESI stores the ship's own name, which is the same string D-Scan prints, so
  // an exact match is the dependable path.
  const named = onHull.find((p) => shipNameKey(p.shipName ?? '') === name);
  if (named) return named;

  // Otherwise fall back to the client's default `<Pilot>'s <Type>` naming,
  // anchored at the start: searching for the pilot's name anywhere in the cell
  // would let "Bob" claim "Bobby's Loki". A tie is left unresolved rather than
  // attributed to whichever pilot the roster happens to list first.
  const owners = onHull.filter((p) => name.startsWith(`${p.characterName.toLowerCase()}'s `));
  return owners.length === 1 ? (owners[0] ?? null) : null;
}

/**
 * Resolves a scan's ship rows against the roster. Each row consumes the pilot
 * it resolves to, so a second row on the same pilot — a hostile under a copied
 * name, or a spare hull on grid — comes back unmatched instead of folding into
 * a clean scan, and two friendlies sharing a hull name each take a row. Only
 * pilots in `shown` are recorded with the hull the scan listed them in: the
 * active character resolves so their own hull is not pinned, but has no row.
 */
export function resolveDscan(
  rows: readonly ParsedDscanRow[],
  roster: readonly MapPresenceEntry[],
  shown: ReadonlySet<number>,
): { unmatched: ParsedDscanRow[]; scannedHullByChar: Map<number, number> } {
  const unmatched: ParsedDscanRow[] = [];
  const scannedHullByChar = new Map<number, number>();
  let free = roster;
  for (const row of rows) {
    const pilot = matchDscanRow(row, free);
    if (pilot === null) {
      unmatched.push(row);
      continue;
    }
    free = free.filter((p) => p !== pilot);
    if (shown.has(pilot.characterId)) scannedHullByChar.set(pilot.characterId, row.typeId);
  }
  return { unmatched, scannedHullByChar };
}

// The result area is only a couple hundred pixels wide in a PiP window, so a
// long query echoed back whole would wrap the not-found line over several rows.
const QUERY_ECHO_MAX = 40;

function echoQuery(query: string): string {
  return query.length <= QUERY_ECHO_MAX ? query : `${query.slice(0, QUERY_ECHO_MAX)}…`;
}

function pilotMatchesQuery(p: MapPresenceEntry, needle: string): boolean {
  return (
    p.characterName.toLowerCase().includes(needle) ||
    (p.shipName ?? '').toLowerCase().includes(needle) ||
    (p.shipTypeName ?? '').toLowerCase().includes(needle)
  );
}

/**
 * Search box over the pilot list, plus the list itself. A typed query lifts the
 * pilots it matches (substring over pilot / ship name / hull type) above the
 * unmatched ones with the query marked in their cells, live as it is typed; a
 * query nobody matches shows a not-found line under the box instead. Pasting
 * D-Scan text resolves each ship line against the roster: the unresolved ones
 * pin atop the list as red enemy rows, the resolved pilots lift to just below
 * them on a green row while they still fly the scanned hull, and both stay
 * until the next scan replaces them or the Clear button drops them. Keyed on the system in SystemOverlay: a scan is only
 * in range of the system it was taken in.
 */
function PilotSection({
  others,
  roster,
}: {
  others: readonly MapPresenceEntry[];
  roster: readonly MapPresenceEntry[];
}) {
  const [query, setQuery] = useState('');
  const [dscan, setDscan] = useState<DscanResult | null>(null);
  // Wrapped rather than a bare string so re-showing the same text is a real
  // state change: the TTL effect keys off identity and restarts its timer.
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  // Read at paste time only: a scan result is a snapshot of one scan, so live
  // presence churn must not re-resolve it. Matching is against the whole
  // roster, including the active character: a scan taken from one alt's client
  // lists the other's hull, and a pilot missing from the match roster resolves
  // as an enemy.
  const listsRef = useRef({ others, roster });
  useEffect(() => {
    listsRef.current = { others, roster };
  }, [others, roster]);
  const scanCount = useRef(0);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_TTL_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  async function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    // The clipboard is only readable while the event is being dispatched, so
    // parse and claim the paste before anything is awaited.
    const rows = parseDscanPaste(e.clipboardData.getData('text'));
    if (rows.length === 0) return; // not D-Scan — let it land as a typed query
    e.preventDefault();
    // The paste is claimed, so the box holds nothing the user meant to keep.
    // Cleared before the await, which anything typed during would otherwise
    // lose when the scan settles.
    setQuery('');
    const scan = ++scanCount.current;

    // Which type ids are hulls comes from the SDE, cached per id for the
    // session. Null when the lookup failed, which `requestJson` has already
    // surfaced as a toast.
    const types = await fetchScanTypes(rows.map((row) => row.typeId));
    // Several pastes can be in the air at once, and they need not settle in
    // order. Only the newest scan may touch the panel; an overtaken one drops
    // its result instead of replacing a fresher set with a staler one.
    if (scan !== scanCount.current) return;
    if (types === null) {
      // The toast landed in the opener document, which sits behind the game
      // client while the overlay is a PiP window, so the failure has to show
      // in the panel. Silence here would read as a scan holding no ships, and
      // the pinned set is left alone rather than cleared on no information.
      setNotice({ text: 'Ship list unavailable, D-SCAN not read' });
      return;
    }
    const { others: shown, roster } = listsRef.current;
    // A scan lists everything in range, most of it not a ship at all; only what
    // the SDE files under the Ship category belongs against a ship list.
    // Gating on the parsed rows rather than the ship rows keeps a scan holding
    // no ships from being mistaken for a typed query.
    //
    // A type id the SDE has never heard of is kept: a hull released after this
    // build's SDE arrives that way, and an intel panel that hides a hostile
    // is worse than one that lists a novel structure.
    const ships = rows.filter((row) => types.get(row.typeId)?.isShip ?? true);
    if (ships.length === 0) {
      setNotice({ text: 'No ships in D-SCAN' });
      return;
    }
    setNotice(null);
    // A scan is a full snapshot of what is in range, so it replaces the last
    // result outright — a scan of only the active character's hull leaves
    // nothing to show or clear. Scan order is kept.
    const { unmatched, scannedHullByChar } = resolveDscan(
      ships,
      roster,
      new Set(shown.map((p) => p.characterId)),
    );
    const enemies = unmatched.map((row, i) => ({
      key: `d:${scan}:${row.typeId}:${i}`,
      name: row.name,
      typeName: row.typeName,
      shipClass: resolveShipClass(row.typeId, types.get(row.typeId)?.groupId ?? null),
    }));
    setDscan(
      enemies.length > 0 || scannedHullByChar.size > 0 ? { enemies, scannedHullByChar } : null,
    );
  }

  const needle = query.trim();
  const lowered = needle.toLowerCase();
  const missed =
    needle.length > 0 &&
    !others.some((p) => pilotMatchesQuery(p, lowered)) &&
    !(dscan?.enemies ?? NO_ENEMIES).some((ship) => enemyMatchesQuery(ship, lowered));

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <Input
            value={query}
            placeholder="Search or paste D-SCAN"
            aria-label="Search or paste D-SCAN"
            className="h-7 text-xs"
            onPaste={(e) => void handlePaste(e)}
            onChange={(e) => {
              setQuery(e.target.value);
              setNotice(null);
            }}
          />
          {dscan !== null && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 shrink-0 text-[10px]"
              onClick={() => {
                // A paste still awaiting its lookup would land after the clear;
                // counting it out discards it like an overtaken scan.
                scanCount.current++;
                setDscan(null);
              }}
            >
              Clear D-SCAN
            </Button>
          )}
        </div>
        {(notice !== null || missed) && (
          <div className="text-[11px] italic text-muted-foreground">
            {notice?.text ?? `"${echoQuery(needle)}" not found`}
          </div>
        )}
      </div>
      <Pilots others={others} dscan={dscan} highlight={needle} />
    </>
  );
}

function ConnectionRow({
  edge,
  far,
  sig,
}: {
  edge: MapConnectionEdge;
  far: MapSystemNode | null;
  sig: string | null;
}) {
  const countdown = useEolCountdown(edge);
  const massPalette = useMassPalette();
  const dotColor = connectionStyle(edge, massPalette).stroke;
  const color = systemClassColor(far?.security);
  // connectionBadges already carries an EOL badge; drop it so the live countdown
  // is the single EOL indicator, keeping STATIC / size.
  const badges = connectionBadges(edge).filter((b) => b.key !== 'eol');
  return (
    <li className="flex items-center gap-1.5 text-xs">
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: dotColor }}
        aria-hidden
      />
      {sig && <span className="font-mono text-muted-foreground">{sig.slice(0, 3)}</span>}
      <span className="font-mono font-bold" style={{ color }}>
        {far ? classLabel(far.security, far.trueSec) : '?'}
      </span>
      {far?.tag && (
        <span className="font-mono font-bold" style={{ color }}>
          {far.tag}
        </span>
      )}
      <span className="truncate">{far ? (far.alias ?? far.name) : 'Unknown'}</span>
      {badges.map((b) => (
        <span
          key={b.key}
          className={cn(
            'rounded px-1 text-[9px] font-semibold uppercase',
            b.tone === 'danger'
              ? 'bg-red-500/20 text-red-500'
              : b.tone === 'warn'
                ? 'bg-amber-500/20 text-amber-500'
                : 'bg-muted text-muted-foreground',
          )}
        >
          {b.label}
        </span>
      ))}
      {countdown && (
        <span className="text-[10px] font-semibold text-amber-500">
          {countdown}
          {isEolEstimate(edge) && (
            <span className="font-normal italic text-muted-foreground"> est.</span>
          )}
        </span>
      )}
    </li>
  );
}

function Connections({ node, viewData }: { node: MapSystemNode; viewData: MapViewData }) {
  const nodeById = new Map(viewData.systems.map((s) => [s.id, s]));
  const edges = viewData.connections.filter(
    (c) => (c.source === node.id || c.target === node.id) && c.scope !== 'abyssal',
  );
  // The in-system scan id (3-char `sigId`) of the sig that resolves to each
  // connection — the sig as seen on *this* system's scanner, not the far side.
  const sigByConn = new Map<string, string>();
  for (const s of viewData.signatures) {
    if (s.mapSystemId === node.id && s.mapConnectionId) sigByConn.set(s.mapConnectionId, s.sigId);
  }
  if (edges.length === 0) {
    return (
      <div className="border-t border-foreground/10 pt-2 text-[11px] italic text-muted-foreground">
        No connections
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-0.5 border-t border-foreground/10 pt-2">
      {edges.map((edge) => {
        const farId = edge.source === node.id ? edge.target : edge.source;
        return (
          <ConnectionRow
            key={edge.id}
            edge={edge}
            far={nodeById.get(farId) ?? null}
            sig={sigByConn.get(edge.id) ?? null}
          />
        );
      })}
    </ul>
  );
}

/**
 * Read-only floating-overlay panel: the active character's current system
 * (class + tag prominent, name secondary), the other pilots in that system and
 * their ships, and the non-abyssal connections out with mass/EOL state. Renders
 * the live `viewData` + presence store + active-character context the map page
 * already maintains, so it stays in sync with no extra data wiring. Must render
 * (via a PiP portal) inside `MapPresenceProvider` + `MapActiveCharProvider`.
 */
export function SystemOverlay({ viewData }: { viewData: MapViewData }) {
  const { activeCharId, activeCharSystemId } = useMapActiveChar();
  const roster = usePresenceForSystem(activeCharSystemId ?? -1);

  if (activeCharSystemId == null) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-4 text-center text-sm text-muted-foreground">
        No tracked character located
      </div>
    );
  }

  const node = viewData.systems.find((s) => s.systemId === activeCharSystemId) ?? null;
  const others = roster.filter((p) => p.characterId !== activeCharId);
  // Any roster entry resolves the system's class/name when the active char's
  // system isn't placed on the chain (off-map fallback header).
  const fallback = roster.find((p) => p.characterId === activeCharId) ?? roster[0] ?? null;

  return (
    <div className="flex flex-col gap-2 p-2 text-sm">
      <Header node={node} fallback={fallback} mapId={viewData.map.id} />
      <PilotSection key={activeCharSystemId} others={others} roster={roster} />
      {node && <Connections node={node} viewData={viewData} />}
    </div>
  );
}
