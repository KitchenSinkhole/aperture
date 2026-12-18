import { z } from 'zod';
import { apertureConfig } from '../../../aperture.config';

/** Keys of the per-map sync configuration exposed to linked apps. */
export const USER_API_SYNC_DATA_SETS = [
  'map',
  'signatures',
  'notes',
  'structures',
  'kills',
  'pilots',
  'massLog',
] as const;

export type UserApiSyncDataSet = (typeof USER_API_SYNC_DATA_SETS)[number];

const intervalEntrySchema = z.object({ intervalSec: z.number().int().positive() });
const onDemandEntrySchema = z.object({ mode: z.literal('on_demand') });
const entrySchema = z.union([intervalEntrySchema, onDemandEntrySchema]);

/** Partial overrides managers may store on `ap_map.api_sync`. */
export const userApiSyncOverridesSchema = z
  .object({
    map: entrySchema.optional(),
    signatures: entrySchema.optional(),
    notes: entrySchema.optional(),
    structures: entrySchema.optional(),
    kills: entrySchema.optional(),
    pilots: entrySchema.optional(),
    massLog: entrySchema.optional(),
  })
  .strict();

export type UserApiSyncOverrides = z.infer<typeof userApiSyncOverridesSchema>;

export type UserApiSyncEntry =
  | { intervalSec: number }
  | { mode: 'on_demand' };

export type UserApiSyncConfig = Record<UserApiSyncDataSet, UserApiSyncEntry>;

function boundsOf(set: UserApiSyncDataSet): { minSec: number; maxSec: number } | null {
  const b = apertureConfig.USER_API_SYNC_BOUNDS[set];
  if ('minSec' in b) return b;
  return null;
}

function defaultOf(set: UserApiSyncDataSet): UserApiSyncEntry {
  return apertureConfig.USER_API_SYNC_DEFAULTS[set];
}

/** Clamps one stored override to its data set's bounds, or returns the default. */
function normaliseEntry(set: UserApiSyncDataSet, raw: unknown): UserApiSyncEntry {
  const parsed = entrySchema.safeParse(raw);
  if (!parsed.success) return defaultOf(set);
  const entry = parsed.data;
  if ('mode' in entry) return entry;
  const bounds = boundsOf(set);
  if (!bounds) return defaultOf(set);
  const intervalSec = Math.min(Math.max(entry.intervalSec, bounds.minSec), bounds.maxSec);
  return { intervalSec };
}

/** Effective sync config for one map: defaults filled in, overrides validated. */
export function resolveUserApiSyncConfig(
  overrides: UserApiSyncOverrides | null | undefined,
): UserApiSyncConfig {
  const parsed = userApiSyncOverridesSchema.safeParse(overrides ?? {});
  const stored = parsed.success ? parsed.data : {};
  const out = {} as UserApiSyncConfig;
  for (const set of USER_API_SYNC_DATA_SETS) {
    const raw = stored[set];
    out[set] = raw === undefined ? defaultOf(set) : normaliseEntry(set, raw);
  }
  return out;
}

/** Validates manager input before persisting; unknown keys are stripped. */
export function sanitiseUserApiSyncOverrides(
  input: unknown,
): UserApiSyncOverrides | null {
  const parsed = userApiSyncOverridesSchema.safeParse(input);
  if (!parsed.success) return null;
  const entries = Object.entries(parsed.data).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return null;
  return Object.fromEntries(entries) as UserApiSyncOverrides;
}

/** Whether two override blobs differ (after normalisation to effective config). */
export function userApiSyncChanged(
  before: UserApiSyncOverrides | null | undefined,
  after: UserApiSyncOverrides | null | undefined,
): boolean {
  const a = resolveUserApiSyncConfig(before);
  const b = resolveUserApiSyncConfig(after);
  return USER_API_SYNC_DATA_SETS.some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** Lists data sets whose effective intervals changed (for `api.sync_changed`). */
export function userApiSyncChangedSets(
  before: UserApiSyncOverrides | null | undefined,
  after: UserApiSyncOverrides | null | undefined,
): UserApiSyncDataSet[] {
  const a = resolveUserApiSyncConfig(before);
  const b = resolveUserApiSyncConfig(after);
  return USER_API_SYNC_DATA_SETS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** Whether two resolved sync configs match. */
export function userApiSyncConfigEqual(a: UserApiSyncConfig, b: UserApiSyncConfig): boolean {
  return USER_API_SYNC_DATA_SETS.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/** Override blob to persist for a resolved config (omit keys that match defaults). */
export function userApiSyncOverridesFromConfig(config: UserApiSyncConfig): UserApiSyncOverrides | null {
  const defaults = resolveUserApiSyncConfig(null);
  const out: UserApiSyncOverrides = {};
  for (const key of USER_API_SYNC_DATA_SETS) {
    if (JSON.stringify(config[key]) !== JSON.stringify(defaults[key])) {
      out[key] = config[key];
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}