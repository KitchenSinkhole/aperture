'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ViewportPortal, useNodes } from '@xyflow/react';

import { buildHeatZones, zoneColor, zoneOpacity } from '@/lib/map/heatField';
import { DEFAULT_HEAT_STRENGTH, HEATMAPS, heatSpots, withStrength } from '@/lib/map/heatmap';
import { computeKillHeat, computeLatestKillHeat } from '@/lib/map/killHeat';
import { computeScanHeat } from '@/lib/map/scanHeat';
import { computeSiteHeat } from '@/lib/map/siteHeat';
import type { HeatSpot, HeatmapKind, MapSignature, MapSystemNode } from '@/types';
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

type KillKind = 'kills' | 'latestKills';

function SignatureHeat({
  kind,
  systems,
  signatures,
  thresholdMinutes,
}: {
  kind: Exclude<HeatmapKind, KillKind>;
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

function KillHeat({
  kind,
  mapId,
  systems,
}: {
  kind: KillKind;
  mapId: string;
  systems: MapSystemNode[];
}) {
  const systemsKey = systems
    .map((s) => s.systemId)
    .sort((a, b) => a - b)
    .join();
  const kills = useRecentKills(mapId, kind === 'latestKills' ? 'latest' : 'hour', systemsKey);
  const nowMs = useNow();
  const heat = useMemo(
    () =>
      kind === 'latestKills'
        ? computeLatestKillHeat(systems, kills, nowMs)
        : computeKillHeat(systems, kills, nowMs),
    [kind, systems, kills, nowMs],
  );
  return <PlacedZones kind={kind} heat={heat} />;
}

/** The chosen heatmap over the live canvas. Must render as a child of `<ReactFlow>`. */
export function HeatmapLayer({
  kind,
  mapId,
  systems,
  signatures,
  thresholdMinutes,
}: {
  kind: HeatmapKind;
  mapId: string;
  systems: MapSystemNode[];
  signatures: MapSignature[];
  thresholdMinutes: number;
}) {
  return kind === 'kills' || kind === 'latestKills' ? (
    <KillHeat kind={kind} mapId={mapId} systems={systems} />
  ) : (
    <SignatureHeat
      kind={kind}
      systems={systems}
      signatures={signatures}
      thresholdMinutes={thresholdMinutes}
    />
  );
}
