'use server';

import { and, eq, inArray } from 'drizzle-orm';
import { signIn, signOut } from '@/lib/auth';
import { db } from '@/db/client';
import { apCharacter, apMap, apMapCharacterTracking, apMapTrackingSeed } from '@/db/schema';
import { requireSession, assertCharacterOwnership } from '@/lib/session';
import { setLinkCookie } from '@/lib/auth/link-cookie';
import { canViewMap } from '@/lib/auth/rights';
import {
  listCharacterTracking,
  setAutoTrackNewMaps,
  startTrackingCharacter,
  stopTrackingCharacter,
  stopTrackingEverywhere,
} from '@/lib/jobs/tracking';
import { getLogger } from '@/lib/log/logger';
import type { AccountCharacterTracking } from '@/types';

const log = getLogger('server');

export type TrackingResult = { ok: true } | { ok: false; error: string };
export type MapTracking = { mapName: string | null; trackedIds: string[] };
export type StopEverywhereResult = { ok: true; removed: number } | { ok: false; error: string };

/**
 * Track or untrack one of the account's characters on a **specific map** (the
 * Characters panel checkbox; per-map-character-tracking plan). Validates
 * ownership of the character and that the acting user can view the map, then
 * `startTrackingCharacter` (enable) / `stopTrackingCharacter` (disable) for that
 * one map.
 *
 * Before either, it ensures the `ap_map_tracking_seed` marker exists for this
 * `(map, account)` — so deselecting the *last* character leaves an empty
 * selection that the next `subscribe` won't mistake for a fresh map and
 * re-seed. The marker normally already exists (the user is on the map, which
 * seeds on subscribe); this is belt-and-braces.
 */
export async function setCharacterTrackingAction(
  characterId: string,
  mapId: string,
  enabled: boolean,
): Promise<TrackingResult> {
  const session = await requireSession();
  let target: bigint;
  let map: bigint;
  try {
    target = BigInt(characterId);
    map = BigInt(mapId);
  } catch {
    return { ok: false, error: 'Invalid character or map.' };
  }
  if (!(await assertCharacterOwnership(target, session.userId))) {
    return { ok: false, error: 'That character is not available on this account.' };
  }
  // View rights are the acting user's (they're the one looking at the map); the
  // tracked character is just being folded onto it.
  if (!(await canViewMap(BigInt(session.characterId), map))) {
    return { ok: false, error: 'That map is not available.' };
  }

  // Mark the map configured so an intentional empty selection survives the next
  // subscribe (the seed runs only when this marker is absent).
  await db
    .insert(apMapTrackingSeed)
    .values({ mapId: map, userId: session.userId })
    .onConflictDoNothing();

  if (enabled) {
    await startTrackingCharacter({ mapId: map, characterId: target });
  } else {
    await stopTrackingCharacter({ mapId: map, characterId: target });
  }

  return { ok: true };
}

/**
 * The account's tracked character ids on `mapId`, plus the map's display name,
 * for the Characters panel to initialize its per-map checkboxes when opened on
 * a map. Returns an empty selection if the acting user can't view the map or
 * the id is malformed.
 */
export async function getMapTrackingAction(mapId: string): Promise<MapTracking> {
  const session = await requireSession();
  let map: bigint;
  try {
    map = BigInt(mapId);
  } catch {
    return { mapName: null, trackedIds: [] };
  }
  if (!(await canViewMap(BigInt(session.characterId), map))) {
    return { mapName: null, trackedIds: [] };
  }

  const [mapRow] = await db.select({ name: apMap.name }).from(apMap).where(eq(apMap.id, map));

  const rows = await db
    .select({ characterId: apMapCharacterTracking.characterId })
    .from(apMapCharacterTracking)
    .innerJoin(apCharacter, eq(apCharacter.id, apMapCharacterTracking.characterId))
    .where(and(eq(apMapCharacterTracking.mapId, map), eq(apCharacter.userId, session.userId)));

  return { mapName: mapRow?.name ?? null, trackedIds: rows.map((r) => r.characterId.toString()) };
}

/**
 * Account-level tracking state for the Characters panel: for every character on
 * the account (kicked/banned included, so leftover rows stay visible), its
 * `autoTrackNewMaps` setting and where it is tracked. Maps are named only when
 * live and viewable by that character; the rest are a bare count.
 */
export async function getAccountTrackingAction(): Promise<AccountCharacterTracking[]> {
  const session = await requireSession();
  const characters = await db
    .select({ id: apCharacter.id, autoTrackNewMaps: apCharacter.autoTrackNewMaps })
    .from(apCharacter)
    .where(eq(apCharacter.userId, session.userId))
    .orderBy(apCharacter.id);

  return Promise.all(
    characters.map(async (c) => {
      const { maps, otherCount } = await listCharacterTracking(c.id);
      return {
        characterId: c.id.toString(),
        autoTrackNewMaps: c.autoTrackNewMaps,
        maps: maps.map((m) => ({ id: m.mapId.toString(), name: m.name })),
        otherMapCount: otherCount,
      };
    }),
  );
}

/**
 * The account's character ids among `ids`, any status. Kicked/banned characters
 * are deliberately accepted: their account may still turn their tracking off.
 */
async function ownedCharacterIds(ids: bigint[], userId: number): Promise<Set<bigint>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: apCharacter.id })
    .from(apCharacter)
    .where(and(inArray(apCharacter.id, ids), eq(apCharacter.userId, userId)));
  return new Set(rows.map((r) => r.id));
}

function parseCharacterIds(ids: string[]): bigint[] | null {
  try {
    return [...new Set(ids.map((id) => BigInt(id)))];
  } catch {
    return null;
  }
}

/** Set one character's "Track on new maps" (`ap_character.auto_track_new_maps`). */
export async function setAutoTrackNewMapsAction(
  characterId: string,
  enabled: boolean,
): Promise<TrackingResult> {
  const session = await requireSession();
  if (typeof enabled !== 'boolean') return { ok: false, error: 'Invalid setting.' };
  let target: bigint;
  try {
    target = BigInt(characterId);
  } catch {
    return { ok: false, error: 'Invalid character.' };
  }
  if (!(await ownedCharacterIds([target], session.userId)).has(target)) {
    return { ok: false, error: 'That character is not available on this account.' };
  }
  await setAutoTrackNewMaps(target, enabled);
  return { ok: true };
}

/**
 * Stop tracking everywhere for each listed character (`stopTrackingEverywhere`:
 * turns "Track on new maps" off and clears every tracking row). All-or-nothing
 * on ownership: if any id isn't on the account, nothing changes. Characters are
 * stopped one at a time, so a failure partway leaves the earlier ones stopped and
 * returns an error naming how many rows were already cleared. Returns the total
 * number of tracking rows removed.
 */
export async function stopTrackingEverywhereAction(
  characterIds: string[],
): Promise<StopEverywhereResult> {
  const session = await requireSession();
  const targets = parseCharacterIds(characterIds);
  if (!targets) return { ok: false, error: 'Invalid character.' };
  const owned = await ownedCharacterIds(targets, session.userId);
  if (targets.some((id) => !owned.has(id))) {
    return { ok: false, error: 'A character is not available on this account.' };
  }

  let removed = 0;
  for (const characterId of targets) {
    try {
      const { removedMapIds } = await stopTrackingEverywhere(characterId);
      removed += removedMapIds.length;
    } catch (err) {
      log.error('stop tracking everywhere failed partway', { characterId, err });
      return {
        ok: false,
        error: `Stopping tracking failed partway (${removed} map selections cleared). Try again.`,
      };
    }
  }
  return { ok: true, removed };
}

/**
 * Start the EVE OAuth flow to attach another character to the current account.
 * Sets the signed link cookie so the jwt callback links the new character to
 * this `userId` instead of minting a fresh account. Redirects to EVE SSO.
 */
export async function addCharacterAction(): Promise<void> {
  const session = await requireSession();
  await setLinkCookie(session.userId);
  await signIn('eve', { redirectTo: '/maps' });
}

/** Sign out and return to the public splash. */
export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: '/' });
}
