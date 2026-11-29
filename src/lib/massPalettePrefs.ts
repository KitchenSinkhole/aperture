'use client';

import { useSyncExternalStore } from 'react';

/**
 * Connection mass-colour palette preference. Client-only, persisted to
 * localStorage. `colourblind` swaps the wormhole fresh / reduced / critical
 * stroke colours for a set that stays distinct under red-green colour
 * blindness. Defaults to `standard`. Surfaced in the Map Settings → Settings
 * tab, and exposed as a subscribable store so a toggle recolours open maps
 * immediately.
 */

export const MASS_PALETTE_KEY = 'aperture:mass-palette';

export type MassPalette = 'standard' | 'colourblind';

const listeners = new Set<() => void>();
let cache: MassPalette | null = null;

function compute(): MassPalette {
  try {
    return localStorage.getItem(MASS_PALETTE_KEY) === 'colourblind' ? 'colourblind' : 'standard';
  } catch {
    return 'standard';
  }
}

/** Current palette from localStorage (`standard` when unset or unreadable). */
export function readMassPalette(): MassPalette {
  if (cache == null) cache = compute();
  return cache;
}

/** Persist the palette and notify subscribers so open maps recolour. */
export function writeMassPalette(palette: MassPalette): void {
  try {
    localStorage.setItem(MASS_PALETTE_KEY, palette);
  } catch {}
  cache = palette;
  for (const listener of listeners) listener();
}

/** Subscribe to palette changes; returns an unsubscribe fn. */
export function subscribeMassPalette(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The current palette as React state; `standard` during SSR. */
export function useMassPalette(): MassPalette {
  return useSyncExternalStore(subscribeMassPalette, readMassPalette, () => 'standard');
}
