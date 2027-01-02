import { z } from 'zod';
import { ACTIVITY_GRID_HOURS, gridIndex } from '@/lib/map/activityGrid';
import type { ActivityGrid, ActivityGridEntity } from '@/types';
import { apertureConfig } from '../../../aperture.config';

const ZKB_BASE = 'https://zkillboard.com';

export const zkbKillSchema = z
  .object({
    killmail_id: z.number().int(),
    killmail_time: z.string().optional(),
    solar_system_id: z.number().int().optional(),
    victim: z
      .object({
        character_id: z.number().int().optional(),
        corporation_id: z.number().int().optional(),
        alliance_id: z.number().int().optional(),
        ship_type_id: z.number().int().optional(),
      })
      .passthrough()
      .optional(),
    attackers: z.array(z.unknown()).optional(),
    zkb: z
      .object({
        hash: z.string().optional(),
        totalValue: z.number().optional(),
        locationID: z.number().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

export const zkbRecentKillsSchema = z.array(zkbKillSchema);

export type ZkbKill = z.infer<typeof zkbKillSchema>;

/**
 * What zKillboard's per-system list endpoint actually returns for each kill:
 * the id, the ESI hash, and zkb-derived value. Victim / ship / time / attacker
 * count are *not* in this response — they come from the full ESI killmail,
 * which the `hash` unlocks (see `@/lib/map/killboard`).
 */
export type RecentKillSummary = {
  killmailId: number;
  hash: string | null;
  href: string;
  totalValue: number | null;
};

export class ZkbRateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number | null) {
    super('zKillboard rate limit reached');
    this.name = 'ZkbRateLimitError';
  }
}

export class ZkbHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`zKillboard request failed: ${status}`);
    this.name = 'ZkbHttpError';
  }
}

async function zkbJson(path: string): Promise<unknown> {
  const res = await fetch(`${ZKB_BASE}${path}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': apertureConfig.INTEGRATION_USER_AGENT,
    },
    signal: AbortSignal.timeout(apertureConfig.INTEGRATION_REQUEST_TIMEOUT_MS),
  });

  if (res.status === 420 || res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after'));
    throw new ZkbRateLimitError(Number.isFinite(retryAfter) ? retryAfter : null);
  }
  if (!res.ok) {
    throw new ZkbHttpError(res.status, await res.text());
  }

  return res.json();
}

export async function recentKillsForSystem(
  systemId: number,
  limit = 5,
): Promise<RecentKillSummary[]> {
  const parsed = zkbRecentKillsSchema.parse(
    await zkbJson(`/api/kills/solarSystemID/${systemId}/`),
  );
  return parsed.slice(0, limit).map((kill) => ({
    killmailId: kill.killmail_id,
    hash: kill.zkb?.hash ?? null,
    href: `${ZKB_BASE}/kill/${kill.killmail_id}/`,
    totalValue: kill.zkb?.totalValue ?? null,
  }));
}

const hourlyKills = z.number().int().nonnegative();

// zKillboard leaves out hours without kills. Its PHP encoder writes the rest as a
// list when the hours run from 0 without a gap, which a partial day can also do,
// and as an object otherwise.
const activityDaySchema = z
  .union([
    z.array(hourlyKills).max(24),
    z.record(z.string().regex(/^(1?\d|2[0-3])$/), hourlyKills),
  ])
  .optional();

const WEEKDAYS = ['0', '1', '2', '3', '4', '5', '6'] as const;

export const zkbActivitySchema = z.object({
  error: z.string().optional(),
  activity: z
    .object({
      '0': activityDaySchema,
      '1': activityDaySchema,
      '2': activityDaySchema,
      '3': activityDaySchema,
      '4': activityDaySchema,
      '5': activityDaySchema,
      '6': activityDaySchema,
    })
    .optional(),
});

const STATS_TYPE: Record<ActivityGridEntity, string> = {
  system: 'solarSystemID',
  corporation: 'corporationID',
};

// Also the answer for a real corporation that zKillboard has no statistics for.
const UNKNOWN_ENTITY_ERROR = 'Invalid type or id';

/**
 * Kills per hour of the EVE week over about the last 90 days, or null when
 * zKillboard has no grid for the entity. Any other error it reports in the body
 * of a 200 throws.
 */
export async function weeklyActivity(
  entityType: ActivityGridEntity,
  entityId: bigint,
): Promise<ActivityGrid | null> {
  // Without the trailing `/kills/` the API answers with a redirect.
  const { error, activity } = zkbActivitySchema.parse(
    await zkbJson(`/api/stats/${STATS_TYPE[entityType]}/${entityId}/kills/`),
  );
  if (error !== undefined && error !== UNKNOWN_ENTITY_ERROR) {
    throw new Error(`zKillboard reported an error: ${error}`);
  }
  if (!activity) return null;

  const grid: ActivityGrid = new Array<number>(ACTIVITY_GRID_HOURS).fill(0);
  for (const weekday of WEEKDAYS) {
    for (const [hour, kills] of Object.entries(activity[weekday] ?? {})) {
      grid[gridIndex(Number(weekday), Number(hour))] = kills;
    }
  }
  return grid;
}
