'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ViewportPortal, useNodes } from '@xyflow/react';
import { Users } from 'lucide-react';

import { computeDangerHeat, findPossibleCamps } from '@/lib/map/dangerHeat';
import { buildHeatZones, zoneColor, zoneOpacity } from '@/lib/map/heatField';
import {
  DEFAULT_HEAT_STRENGTH,
  HEATMAPS,
  heatSpots,
  solarSystemsKey,
  withStrength,
} from '@/lib/map/heatmap';
import { computeHuntingHeat } from '@/lib/map/huntingHeat';
import { computeIskHeat, computeKillHeat, computeLatestKillHeat } from '@/lib/map/killHeat';
import { NODE_HEIGHT } from '@/lib/map/placement';
import { computePrimeTimeHeat } from '@/lib/map/primeTimeHeat';
import { computeScanHeat } from '@/lib/map/scanHeat';
import { computeSiteHeat } from '@/lib/map/siteHeat';
import type {
  EveHour,
  HeatSpot,
  HeatmapKind,
  MapHunting,
  MapKillRows,
  MapKillView,
  MapSignature,
  MapSystemActivity,
  MapSystemNode,
} from '@/types';
import { useHeatmapStrength } from './useMapHeatmap';
import { useRecentKills } from './useRecentKills';

// How often age-based heat is re-evaluated against the wall clock.
const TICK_MS = 60_000;

/** Translucent merging zones drawn in flow coordinates, beneath the map's edges and nodes. */
export function HeatZones({
  kind,
  spots,
  strength = DEFAULT_HEAT_STRENGTH,
  coarse = false,
}: {
  kind: HeatmapKind;
  spots: HeatSpot[];
  strength?: number;
  coarse?: boolean;
}) {
  // Keyed by value, so only a change to a source reshapes the field; deferred, so
  // a drag paints the moving node without waiting for it.
  const sources = useDeferredValue(JSON.stringify(spots));
  const deferredCoarse = useDeferredValue(coarse);
  const zones = useMemo(
    () => buildHeatZones(JSON.parse(sources) as HeatSpot[], { coarse: deferredCoarse }),
    [sources, deferredCoarse],
  );
  return (
    <svg
      data-slot="heatmap"
      aria-hidden
      width={1}
      height={1}
      className="pointer-events-none absolute top-0 left-0 -z-10 overflow-visible"
    >
      {zones.map(({ level, path }, i) => (
        <path
          key={level}
          data-heat-level={level}
          // This level's area with the next one cut out, so bands never tint each other.
          d={path + (zones[i + 1]?.path ?? '')}
          fillRule="evenodd"
          fill={zoneColor(kind, level)}
          fillOpacity={zoneOpacity(kind, level, strength)}
          stroke={zoneColor(kind, level)}
          strokeOpacity={withStrength(HEATMAPS[kind].opacity * 1.5, strength)}
          strokeWidth={1}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

function useNow(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);
  return nowMs;
}

function PlacedZones({ kind, heat }: { kind: HeatmapKind; heat: Map<string, number> }) {
  // The live canvas nodes, so a zone follows its system while it is dragged.
  const nodes = useNodes();
  const spots = useMemo(() => heatSpots(nodes, heat), [nodes, heat]);
  // The field is rebuilt every frame a hot system is dragged, so it is sampled
  // coarsely until the drop.
  const draggingHeat = nodes.some((node) => node.dragging && heat.has(node.id));
  const [strength] = useHeatmapStrength();
  return (
    <ViewportPortal>
      <HeatZones kind={kind} spots={spots} strength={strength} coarse={draggingHeat} />
    </ViewportPortal>
  );
}

// Far enough left to end before the badges on the bottom-right of the narrowest
// card, and close enough to fit between two cards packed as tightly as a drop allows.
const CAMP_MARK_LEFT = -18;
const CAMP_MARK_GAP = 2;

/**
 * A mark hanging off the bottom-left corner of each system with a possible camp,
 * the one corner where a system node has no badges of its own.
 */
function CampMarks({ camps }: { camps: Map<string, number> }) {
  const nodes = useNodes();
  return (
    <ViewportPortal>
      {nodes.map((node) => {
        const pilots = node.type === 'system' ? camps.get(node.id) : undefined;
        if (pilots === undefined) return null;
        const x = node.position.x + CAMP_MARK_LEFT;
        const y = node.position.y + (node.measured?.height ?? NODE_HEIGHT) + CAMP_MARK_GAP;
        return (
          <div
            key={node.id}
            data-slot="camp-mark"
            className="bg-card pointer-events-none absolute top-0 left-0 flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold whitespace-nowrap text-yellow-700 shadow-sm ring-1 ring-yellow-600/50 dark:text-yellow-200 dark:ring-yellow-200/50"
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            Possible camp
            <Users className="size-2.5" aria-hidden />
            {pilots}
            <span className="sr-only"> {pilots === 1 ? 'pilot' : 'pilots'}</span>
          </div>
        );
      })}
    </ViewportPortal>
  );
}

type KillKind = 'kills' | 'latestKills' | 'iskDestroyed';

function SignatureHeat({
  kind,
  systems,
  signatures,
  thresholdMinutes,
}: {
  kind: Exclude<HeatmapKind, KillKind | 'danger' | 'hunting' | 'primeTime'>;
  systems: MapSystemNode[];
  signatures: MapSignature[];
  thresholdMinutes: number;
}) {
  const nowMs = useNow();
  const heat = useMemo(
    () =>
      kind === 'scanNeed'
        ? computeScanHeat(systems, signatures, thresholdMinutes, nowMs)
        : computeSiteHeat(signatures, kind),
    [kind, systems, signatures, thresholdMinutes, nowMs],
  );
  return <PlacedZones kind={kind} heat={heat} />;
}

/** One view of the recent kills in these systems, and the time to weigh it against. */
function useKillRows<V extends MapKillView>(mapId: string, view: V, systems: MapSystemNode[]) {
  return { rows: useRecentKills(mapId, view, solarSystemsKey(systems)), nowMs: useNow() };
}

function KillHeat<V extends MapKillView>({
  kind,
  view,
  compute,
  mapId,
  systems,
}: {
  kind: KillKind;
  view: V;
  compute: (systems: MapSystemNode[], rows: MapKillRows[V][], nowMs: number) => Map<string, number>;
  mapId: string;
  systems: MapSystemNode[];
}) {
  const { rows, nowMs } = useKillRows(mapId, view, systems);
  const heat = useMemo(() => compute(systems, rows, nowMs), [compute, systems, rows, nowMs]);
  return <PlacedZones kind={kind} heat={heat} />;
}

function DangerHeat({ mapId, systems }: { mapId: string; systems: MapSystemNode[] }) {
  const { rows: gangs, nowMs } = useKillRows(mapId, 'gangs', systems);
  const heat = useMemo(() => computeDangerHeat(systems, gangs, nowMs), [systems, gangs, nowMs]);
  const camps = useMemo(() => findPossibleCamps(systems, gangs, nowMs), [systems, gangs, nowMs]);
  return (
    <>
      <PlacedZones kind="danger" heat={heat} />
      <CampMarks camps={camps} />
    </>
  );
}

function HuntingHeat({
  systems,
  hunting,
}: {
  systems: MapSystemNode[];
  hunting: MapHunting | null;
}) {
  const heat = useMemo(
    () => computeHuntingHeat(systems, hunting?.systems ?? []),
    [systems, hunting],
  );
  return <PlacedZones kind="hunting" heat={heat} />;
}

function PrimeTimeHeat({
  systems,
  activity,
  at: { weekday, hour },
}: {
  systems: MapSystemNode[];
  activity: MapSystemActivity[] | null;
  at: EveHour;
}) {
  const heat = useMemo(
    () => computePrimeTimeHeat(systems, activity ?? [], weekday, hour),
    [systems, activity, weekday, hour],
  );
  return <PlacedZones kind="primeTime" heat={heat} />;
}

/** The chosen heatmap over the live canvas. Must render as a child of `<ReactFlow>`. */
export function HeatmapLayer({
  kind,
  mapId,
  systems,
  signatures,
  thresholdMinutes,
  hunting,
  primeTime,
  primeTimeAt,
}: {
  kind: HeatmapKind;
  mapId: string;
  systems: MapSystemNode[];
  signatures: MapSignature[];
  thresholdMinutes: number;
  hunting: MapHunting | null;
  primeTime: MapSystemActivity[] | null;
  primeTimeAt: EveHour;
}) {
  const onMap = { mapId, systems };
  switch (kind) {
    case 'kills':
      return <KillHeat kind={kind} view="hour" compute={computeKillHeat} {...onMap} />;
    case 'latestKills':
      return <KillHeat kind={kind} view="latest" compute={computeLatestKillHeat} {...onMap} />;
    case 'iskDestroyed':
      return <KillHeat kind={kind} view="value" compute={computeIskHeat} {...onMap} />;
    case 'danger':
      return <DangerHeat {...onMap} />;
    case 'hunting':
      return <HuntingHeat systems={systems} hunting={hunting} />;
    case 'primeTime':
      return <PrimeTimeHeat systems={systems} activity={primeTime} at={primeTimeAt} />;
    default:
      return (
        <SignatureHeat
          kind={kind}
          systems={systems}
          signatures={signatures}
          thresholdMinutes={thresholdMinutes}
        />
      );
  }
}
