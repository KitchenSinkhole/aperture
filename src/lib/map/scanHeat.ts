import type { MapSignature, MapSystemNode } from '@/types';
import { summariseSignatures, type SigSummary } from './signatureIndicators';
import { isWormholeSystem } from './space';

// How badly each system needs scanning, as a heat from 0 to 1. No `Date.now()`
// here — callers pass `nowMs`.

/** Heat added by each unscanned signature. */
const UNSCANNED_HEAT = 0.2;
/** Staleness heat just past the threshold, and at its worst. */
const STALE_HEAT_MIN = 0.15;
const STALE_HEAT_MAX = 0.6;
/** The multiple of the threshold at which staleness heat stops rising. */
const STALE_PEAK_MULTIPLE = 4;

function stalenessHeat(latestMs: number | null, thresholdMs: number, nowMs: number): number {
  if (latestMs === null) return 0;
  const overdue = nowMs - latestMs - thresholdMs;
  if (overdue <= 0) return 0;
  const ramp = Math.min(1, overdue / (thresholdMs * (STALE_PEAK_MULTIPLE - 1)));
  return STALE_HEAT_MIN + (STALE_HEAT_MAX - STALE_HEAT_MIN) * ramp;
}

function systemHeat(
  summary: SigSummary | undefined,
  isWormhole: boolean,
  thresholdMs: number,
  nowMs: number,
): number {
  if (!summary) return isWormhole ? 1 : 0;
  const unscanned = summary.unscannedCount * UNSCANNED_HEAT;
  return Math.min(1, unscanned + stalenessHeat(summary.latestUpdatedAtMs, thresholdMs, nowMs));
}

/** Scanning heat per `ap_map_system.id`; systems needing no attention are absent. */
export function computeScanHeat(
  systems: MapSystemNode[],
  signatures: MapSignature[],
  thresholdMinutes: number,
  nowMs: number,
): Map<string, number> {
  const summaries = summariseSignatures(signatures);
  const out = new Map<string, number>();
  for (const system of systems) {
    const heat = systemHeat(
      summaries.get(system.id),
      isWormholeSystem(system),
      thresholdMinutes * 60_000,
      nowMs,
    );
    if (heat > 0) out.set(system.id, heat);
  }
  return out;
}
