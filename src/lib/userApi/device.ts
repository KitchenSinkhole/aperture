import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { and, count, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { db } from '@/db/client';
import {
  apCharacter,
  apiScope,
  apMap,
  apMapApiToken,
  apUser,
  apUserApiDevice,
} from '@/db/schema';
import { isLoginAllowed } from '@/lib/auth/loginGate';
import { viewableMapPredicate } from '@/lib/auth/rights';
import { encryptToken, decryptToken } from '@/lib/crypto';
import { commitMapEvent } from '@/lib/map/mutations/core';
import {
  USER_API_DEFAULT_MINT_EXPIRY_DAYS,
  accountMainCanUseMap,
  mintMapApiTokenInTx,
} from '@/lib/userApi/mint';
import { invalidateUserApiToken } from '@/lib/userApi/authorize';
import { generateUserApiToken } from '@/lib/userApi/token';
import { isUserApiInstanceEnabled } from '@/lib/userApi/instance';
import type { ApiScope, DeviceApprovalMap, UserApiPublicServe } from '@/types';
import { API_SCOPE_LABEL, formatMissingScopeReason } from '@/lib/userApi/apiScopeLabels';
import {
  encodeDeviceMintBundle,
  parseDeviceMintPayload,
  type DeviceMintBundleEntry,
} from '@/lib/userApi/deviceMintBundle';
import { env } from '@/lib/env';
import { apertureConfig, getUserApiDeviceClient } from '../../../aperture.config';

export { API_SCOPE_LABEL };

declare global {
  var __apertureUserApiDeviceIp: Map<string, { count: number; windowStart: number }> | undefined;
}

const deviceIp =
  globalThis.__apertureUserApiDeviceIp ??
  new Map<string, { count: number; windowStart: number }>();
globalThis.__apertureUserApiDeviceIp = deviceIp;

function hashDeviceCode(deviceCode: string): string {
  return createHash('sha256').update(deviceCode).digest('hex');
}

export function normalizeUserCode(userCode: string): string {
  return userCode.toUpperCase().replace(/[\s-]+/g, '');
}

/** Formats a stored user code as `XXXX-XXXX` for display. */
export function formatUserCodeForDisplay(stored: string): string {
  const bare = normalizeUserCode(stored);
  if (bare.length !== 8) return stored;
  return `${bare.slice(0, 4)}-${bare.slice(4)}`;
}

function formatUserCode(bytes: Buffer): string {
  const alphabet = 'BCDFGHJKLMNPQRSTVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

function deviceCode(): string {
  return randomBytes(32).toString('base64url');
}

function normaliseScopes(scopes: readonly ApiScope[]): ApiScope[] {
  const set = new Set(scopes);
  return apiScope.enumValues.filter((s) => set.has(s));
}

export function checkDeviceIp(ip: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const window = apertureConfig.USER_API_RATE_WINDOW_MS;
  const max = apertureConfig.USER_API_DEVICE_MAX_PER_IP;
  const entry = deviceIp.get(ip);
  if (!entry || now - entry.windowStart >= window) {
    deviceIp.set(ip, { count: 1, windowStart: now });
    return { ok: true };
  }
  if (entry.count >= max) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.windowStart + window - now) / 1000));
    return { ok: false, retryAfterSec };
  }
  entry.count += 1;
  return { ok: true };
}

export function __resetUserApiDeviceRateLimit(): void {
  deviceIp.clear();
}

const startSchema = z.object({
  client: z.string().min(1).max(60),
  scopes: z.array(z.enum(apiScope.enumValues)).min(1),
  multipleMaps: z.boolean().optional(),
});

export function validateDeviceClient(
  clientId: string,
  scopes: ApiScope[],
): { ok: true; client: NonNullable<ReturnType<typeof getUserApiDeviceClient>> } | { ok: false } {
  const client = getUserApiDeviceClient(clientId);
  if (!client) return { ok: false };
  const allowed = new Set(client.allowedScopes);
  if (scopes.some((s) => !allowed.has(s))) return { ok: false };
  return { ok: true, client };
}

const MAX_START_ATTEMPTS = 5;

/** Origin for device verification links (`AUTH_URL` in production; dev may fall back to the request). */
export function deviceVerificationOrigin(requestUrl: string, authUrl: string): string {
  const trimmed = authUrl.trim().replace(/\/+$/, '');
  if (trimmed) {
    try {
      return new URL(trimmed).origin;
    } catch {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('AUTH_URL is not a valid URL.');
      }
    }
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_URL is required in production.');
  }
  return new URL(requestUrl).origin;
}

/** `POST /api/v1/device/start` — begin a device authorization session. */
export const serveUserApiDeviceStart: UserApiPublicServe = async (request: NextRequest) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, status: 400, code: 'invalid_request', error: 'Invalid JSON.' };
  }
  const parsed = startSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: parsed.error.issues[0]?.message ?? 'Invalid input.',
    };
  }
  const clientCheck = validateDeviceClient(parsed.data.client, normaliseScopes(parsed.data.scopes));
  if (!clientCheck.ok) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Unknown client or disallowed scope.',
    };
  }

  const device = deviceCode();
  const expiresAt = new Date(Date.now() + apertureConfig.USER_API_DEVICE_EXPIRES_MS);
  const interval = apertureConfig.USER_API_DEVICE_POLL_INTERVAL_SEC;
  let origin: string;
  try {
    origin = deviceVerificationOrigin(request.url, env.AUTH_URL);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AUTH_URL is misconfigured.';
    return { ok: false, status: 500, code: 'server_error', error: message };
  }
  const scopes = normaliseScopes(parsed.data.scopes);

  for (let attempt = 0; attempt < MAX_START_ATTEMPTS; attempt++) {
    const userCodeDisplay = formatUserCode(randomBytes(8));
    const userCodeStored = normalizeUserCode(userCodeDisplay);
    try {
      await db.insert(apUserApiDevice).values({
        deviceCodeHash: hashDeviceCode(device),
        userCode: userCodeStored,
        client: parsed.data.client,
        multipleMaps: parsed.data.multipleMaps ?? false,
        requestedScopes: scopes,
        expiresAt,
        pollIntervalSec: interval,
      });
      return {
        ok: true,
        data: {
          deviceCode: device,
          userCode: userCodeDisplay,
          verificationUri: `${origin}/device`,
          verificationUriComplete: `${origin}/device?code=${encodeURIComponent(userCodeDisplay)}`,
          interval,
          expiresIn: Math.ceil(apertureConfig.USER_API_DEVICE_EXPIRES_MS / 1000),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('user_code') || msg.includes('user_code_unique')) continue;
      throw err;
    }
  }

  return { ok: false, status: 500, code: 'server_error', error: 'Could not start authorization.' };
};

const pollSchema = z.object({
  deviceCode: z.string().min(10),
});

async function loadSessionByDeviceCode(deviceCodeRaw: string) {
  const [row] = await db
    .select({
      id: apUserApiDevice.id,
      mapId: apUserApiDevice.mapId,
      mintedTokenId: apUserApiDevice.mintedTokenId,
      requestedScopes: apUserApiDevice.requestedScopes,
      pollIntervalSec: apUserApiDevice.pollIntervalSec,
      lastPollAt: apUserApiDevice.lastPollAt,
      status: apUserApiDevice.status,
      expiresAt: apUserApiDevice.expiresAt,
    })
    .from(apUserApiDevice)
    .where(eq(apUserApiDevice.deviceCodeHash, hashDeviceCode(deviceCodeRaw)))
    .limit(1);
  return row ?? null;
}

async function claimPollInterval(
  sessionId: bigint,
  intervalSec: number,
  now: Date,
): Promise<boolean> {
  const pollNotBefore = new Date(now.getTime() - intervalSec * 1000);
  const result = await db.execute<{ id: string }>(sql`
    UPDATE ap_user_api_device
    SET last_poll_at = ${now}
    WHERE id = ${sessionId}
      AND status IN ('pending', 'approved')
      AND (
        last_poll_at IS NULL
        OR last_poll_at <= ${pollNotBefore}
      )
    RETURNING id
  `);
  return result.rows.length > 0;
}

type ConsumedDeviceMintRow = {
  minted_token_enc: string;
  map_id: string;
  minted_token_id: string | null;
  requested_scopes: ApiScope[];
};

function mintedTokenIdsFromSession(
  mintedTokenEnc: string | null,
  mintedTokenId: bigint | null,
): bigint[] {
  const ids = new Set<bigint>();
  if (mintedTokenEnc) {
    try {
      const parsed = parseDeviceMintPayload(decryptToken(mintedTokenEnc));
      if (parsed.kind === 'bundle') {
        for (const entry of parsed.bundle.tokens) ids.add(BigInt(entry.tokenId));
      }
    } catch {
      // ignore decrypt/parse failure — still revoke fallback id when present
    }
  }
  if (mintedTokenId !== null) ids.add(mintedTokenId);
  return [...ids];
}

export async function expireApprovedDeviceSession(sessionId: bigint, now: Date): Promise<void> {
  const revokedIds: bigint[] = [];
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: apUserApiDevice.id,
        status: apUserApiDevice.status,
        mintedTokenEnc: apUserApiDevice.mintedTokenEnc,
        mintedTokenId: apUserApiDevice.mintedTokenId,
      })
      .from(apUserApiDevice)
      .where(eq(apUserApiDevice.id, sessionId))
      .for('update');
    if (!row || row.status !== 'approved') return;
    const ids = mintedTokenIdsFromSession(row.mintedTokenEnc, row.mintedTokenId);
    if (ids.length > 0) {
      await tx
        .update(apMapApiToken)
        .set({ revokedAt: now, revokedReason: 'creator' })
        .where(and(inArray(apMapApiToken.id, ids), isNull(apMapApiToken.revokedAt)));
      revokedIds.push(...ids);
    }
    await tx
      .update(apUserApiDevice)
      .set({ status: 'expired', mintedTokenEnc: null })
      .where(eq(apUserApiDevice.id, sessionId));
  });
  for (const id of revokedIds) invalidateUserApiToken(id);
}

async function consumeApprovedToken(sessionId: bigint, now: Date): Promise<ConsumedDeviceMintRow | undefined> {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          id: apUserApiDevice.id,
          status: apUserApiDevice.status,
          mintedTokenEnc: apUserApiDevice.mintedTokenEnc,
          mapId: apUserApiDevice.mapId,
          mintedTokenId: apUserApiDevice.mintedTokenId,
          requestedScopes: apUserApiDevice.requestedScopes,
          expiresAt: apUserApiDevice.expiresAt,
        })
        .from(apUserApiDevice)
        .where(eq(apUserApiDevice.id, sessionId))
        .for('update');
      if (
        !row ||
        row.status !== 'approved' ||
        !row.mintedTokenEnc ||
        row.mapId === null ||
        row.expiresAt <= now
      ) {
        return undefined;
      }
      const minted_token_enc = row.mintedTokenEnc;
      const plaintext = decryptToken(minted_token_enc);
      parseDeviceMintPayload(plaintext);

      await tx
        .update(apUserApiDevice)
        .set({ status: 'consumed', consumedAt: now, mintedTokenEnc: null })
        .where(eq(apUserApiDevice.id, row.id));

      return {
        minted_token_enc,
        map_id: row.mapId.toString(),
        minted_token_id: row.mintedTokenId?.toString() ?? null,
        requested_scopes: row.requestedScopes,
      };
    });
  } catch {
    return undefined;
  }
}

async function buildDeviceTokenDelivery(consumed: ConsumedDeviceMintRow) {
  const plaintext = decryptToken(consumed.minted_token_enc);
  const parsedMint = parseDeviceMintPayload(plaintext);
  const mintedTokenId = consumed.minted_token_id ? BigInt(consumed.minted_token_id) : null;

  let tokens: Array<{
    mapId: string;
    mapName: string;
    token: string;
    scopes: ApiScope[];
    expiresAt: string | null;
  }>;

  if (parsedMint.kind === 'bundle') {
    tokens = parsedMint.bundle.tokens.map((t) => ({
      mapId: t.mapId,
      mapName: t.mapName,
      token: t.token,
      scopes: t.scopes,
      expiresAt: t.expiresAt,
    }));
  } else {
    const mapId = BigInt(consumed.map_id);
    const [map] = await db
      .select({ name: apMap.name })
      .from(apMap)
      .where(eq(apMap.id, mapId))
      .limit(1);
    if (!map) throw new Error('Map is missing.');
    const [minted] = mintedTokenId
      ? await db
          .select({ expiresAt: apMapApiToken.expiresAt, scopes: apMapApiToken.scopes })
          .from(apMapApiToken)
          .where(eq(apMapApiToken.id, mintedTokenId))
          .limit(1)
      : [];
    tokens = [
      {
        mapId: mapId.toString(),
        mapName: map.name,
        token: parsedMint.token,
        scopes: minted?.scopes ?? consumed.requested_scopes,
        expiresAt: minted?.expiresAt?.toISOString() ?? null,
      },
    ];
  }

  const primary = tokens[0]!;
  const data: Record<string, unknown> = { tokens };
  if (tokens.length === 1) {
    data.token = primary.token;
    data.map = { id: primary.mapId, name: primary.mapName };
    data.scopes = primary.scopes;
    data.expiresAt = primary.expiresAt;
  }
  return data;
}

/**
 * Manual fallback: atomically consumes an approved session and returns minted
 * tokens (competes with the app's `POST /api/v1/device/token` poll).
 */
export async function revealDeviceMintedTokens(
  userCode: string,
  userId: number,
): Promise<
  | { ok: true; tokens: DeviceMintedTokenView[]; token?: string; mapName?: string }
  | { ok: false; error: string }
> {
  const row = await getDeviceSessionForUserCode(userCode);
  if (!row || row.status !== 'approved') {
    return {
      ok: false,
      error:
        row?.status === 'consumed'
          ? 'The app already received this token.'
          : 'Nothing is waiting to reveal.',
    };
  }
  if (row.expiresAt <= new Date()) {
    await expireApprovedDeviceSession(row.id, new Date());
    return { ok: false, error: 'This device code has expired.' };
  }
  if (row.userId !== null && row.userId !== userId) {
    return { ok: false, error: 'You cannot reveal tokens for this code.' };
  }

  const consumed = await consumeApprovedToken(row.id, new Date());
  if (!consumed) {
    return { ok: false, error: 'The app already received this token.' };
  }

  const data = await buildDeviceTokenDelivery(consumed);
  const tokens = (data.tokens as DeviceMintedTokenView[]) ?? [];
  if (tokens.length === 1) {
    return {
      ok: true,
      tokens,
      token: data.token as string,
      mapName: (data.map as { name: string }).name,
    };
  }
  return { ok: true, tokens };
}

/** `POST /api/v1/device/token` — poll by `deviceCode` only (RFC 8628). */
export const serveUserApiDeviceToken: UserApiPublicServe = async (request: NextRequest) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, status: 400, code: 'invalid_request', error: 'Invalid JSON.' };
  }
  const parsed = pollSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: parsed.error.issues[0]?.message ?? 'Invalid input.',
    };
  }

  const row = await loadSessionByDeviceCode(parsed.data.deviceCode);
  if (!row) {
    return {
      ok: false,
      status: 400,
      code: 'expired_token',
      error: 'This device code is unknown or has expired.',
    };
  }

  const now = new Date();

  if (row.expiresAt <= now && row.status === 'pending') {
    await db
      .update(apUserApiDevice)
      .set({ status: 'expired' })
      .where(eq(apUserApiDevice.id, row.id));
    return {
      ok: false,
      status: 400,
      code: 'expired_token',
      error: 'This device code has expired.',
    };
  }

  if (row.status === 'denied') {
    return {
      ok: false,
      status: 403,
      code: 'access_denied',
      error: 'Authorization was denied.',
    };
  }

  if (row.status === 'consumed' || row.status === 'expired') {
    return {
      ok: false,
      status: 400,
      code: 'expired_token',
      error: 'This device code has already been used or has expired.',
    };
  }

  const claimed = await claimPollInterval(row.id, row.pollIntervalSec, now);
  if (!claimed) {
    const waitSec = row.lastPollAt
      ? Math.max(
          1,
          row.pollIntervalSec - Math.floor((now.getTime() - row.lastPollAt.getTime()) / 1000),
        )
      : row.pollIntervalSec;
    return {
      ok: false,
      status: 429,
      code: 'slow_down',
      error: 'Poll again after the interval.',
      retryAfterSec: waitSec,
    };
  }

  if (row.status === 'pending') {
    return {
      ok: false,
      status: 400,
      code: 'authorization_pending',
      error: 'Waiting for approval in the browser.',
    };
  }

  if (row.status === 'approved' && row.expiresAt <= now) {
    await expireApprovedDeviceSession(row.id, now);
    return {
      ok: false,
      status: 400,
      code: 'expired_token',
      error: 'This device code has expired.',
    };
  }

  if (row.status !== 'approved' || row.mapId === null) {
    return { ok: false, status: 500, code: 'server_error', error: 'Approval state is invalid.' };
  }

  const consumed = await consumeApprovedToken(row.id, now);
  if (!consumed) {
    return {
      ok: false,
      status: 400,
      code: 'expired_token',
      error: 'This device code has already been used or has expired.',
    };
  }

  try {
    const data = await buildDeviceTokenDelivery(consumed);
    return { ok: true, data };
  } catch {
    return { ok: false, status: 500, code: 'server_error', error: 'Map is missing.' };
  }
};

function liveTokenWhere(now: Date) {
  return and(
    isNull(apMapApiToken.revokedAt),
    or(isNull(apMapApiToken.expiresAt), gt(apMapApiToken.expiresAt, now)),
  )!;
}

async function liveTokenCountByMap(userId: number, now: Date): Promise<Map<string, number>> {
  const rows = await db
    .select({ mapId: apMapApiToken.mapId, n: count() })
    .from(apMapApiToken)
    .where(and(eq(apMapApiToken.userId, userId), liveTokenWhere(now)))
    .groupBy(apMapApiToken.mapId);
  return new Map(rows.map((r) => [r.mapId.toString(), Number(r.n ?? 0)]));
}

function eligibilityForMap(args: {
  map: { apiEnabled: boolean; apiScopes: ApiScope[] };
  requestedScopes: ApiScope[];
  liveOnMap: number;
  mainCanUse: boolean;
}): { eligible: boolean; disabledReason: string | null } {
  if (!args.mainCanUse) {
    return { eligible: false, disabledReason: "Your account's main cannot use the API on this map." };
  }
  if (!args.map.apiEnabled) {
    return { eligible: false, disabledReason: 'The API is turned off on this map.' };
  }
  const missing = args.requestedScopes.find((s) => !args.map.apiScopes.includes(s));
  if (missing) {
    return { eligible: false, disabledReason: formatMissingScopeReason(missing) };
  }
  const cap = apertureConfig.USER_API_MAX_TOKENS_PER_ACCOUNT_PER_MAP;
  if (args.liveOnMap >= cap) {
    return {
      eligible: false,
      disabledReason: `Token limit reached: you already have ${cap} live tokens on this map`,
    };
  }
  return { eligible: true, disabledReason: null };
}

/** Maps the account's main may consider for a device request. */
export async function listDeviceApprovalMaps(
  userId: number,
  requestedScopes: ApiScope[],
  options: { includeIneligible: boolean },
): Promise<DeviceApprovalMap[]> {
  const now = new Date();
  const [main] = await db
    .select({
      mainId: apCharacter.id,
      mainStatus: apCharacter.status,
      mainCorporationId: apCharacter.corporationId,
      mainAllianceId: apCharacter.allianceId,
    })
    .from(apUser)
    .leftJoin(
      apCharacter,
      and(eq(apCharacter.id, apUser.mainCharacterId), eq(apCharacter.userId, apUser.id)),
    )
    .where(eq(apUser.id, userId));
  if (!main?.mainId || main.mainStatus !== 'active') return [];

  const login = await isLoginAllowed({
    characterId: main.mainId,
    corporationId: main.mainCorporationId,
    allianceId: main.mainAllianceId,
  });
  if (!login) return [];

  const viewable = await viewableMapPredicate(main.mainId);
  const needed = new Set(requestedScopes);
  const [maps, liveByMap] = await Promise.all([
    db
      .select({
        id: apMap.id,
        name: apMap.name,
        apiEnabled: apMap.apiEnabled,
        apiScopes: apMap.apiScopes,
      })
      .from(apMap)
      .where(and(isNull(apMap.deletedAt), viewable === undefined ? sql`true` : viewable)),
    liveTokenCountByMap(userId, now),
  ]);

  const rows: DeviceApprovalMap[] = [];
  for (const m of maps) {
    const { eligible, disabledReason } = eligibilityForMap({
      map: m,
      requestedScopes,
      liveOnMap: liveByMap.get(m.id.toString()) ?? 0,
      mainCanUse: true,
    });
    if (!options.includeIneligible && !eligible) continue;
    rows.push({
      id: m.id.toString(),
      name: m.name,
      apiEnabled: m.apiEnabled,
      apiScopes: normaliseScopes(m.apiScopes).filter((s) => needed.has(s)),
      eligible,
      disabledReason,
    });
  }
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return rows;
}

export async function getDeviceSessionForUserCode(userCode: string) {
  const normalised = normalizeUserCode(userCode);
  const [row] = await db
    .select()
    .from(apUserApiDevice)
    .where(eq(apUserApiDevice.userCode, normalised))
    .limit(1);
  return row ?? null;
}

const approveSchema = z.object({
  userCode: z.string().min(4),
  mapId: z.string().regex(/^\d+$/).optional(),
  mapIds: z.array(z.string().regex(/^\d+$/)).optional(),
  approve: z.boolean(),
});

export type DeviceMintedTokenView = { token: string; mapName: string; mapId: string };

export type DeviceAuthorizationResult =
  | { ok: true; linkedMapCount: number; linkedMapNames: string[] }
  | {
      ok: false;
      error: string;
      rollback?: { mapName: string; reason: string };
    };

/**
 * Approve or deny a device session. Approval mints token(s) and leaves the row
 * `approved` with `minted_token_enc` until poll or manual reveal consumes once.
 */
export async function decideDeviceAuthorization(
  input: z.input<typeof approveSchema>,
  userId: number,
  actorCharacterId: bigint,
): Promise<DeviceAuthorizationResult> {
  if (!(await isUserApiInstanceEnabled())) {
    return { ok: false, error: 'The API is turned off on this instance.' };
  }

  const parsed = approveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message };

  const row = await getDeviceSessionForUserCode(parsed.data.userCode);
  if (!row || row.status !== 'pending') {
    return { ok: false, error: 'This authorization is no longer waiting.' };
  }
  if (row.expiresAt <= new Date()) {
    await db
      .update(apUserApiDevice)
      .set({ status: 'expired' })
      .where(eq(apUserApiDevice.id, row.id));
    return { ok: false, error: 'This code has expired.' };
  }

  if (!parsed.data.approve) {
    await db
      .update(apUserApiDevice)
      .set({ status: 'denied', deniedAt: new Date(), userId })
      .where(and(eq(apUserApiDevice.id, row.id), eq(apUserApiDevice.status, 'pending')));
    return { ok: true, linkedMapCount: 0, linkedMapNames: [] };
  }

  const multiple = row.multipleMaps;
  const mapIdsRaw = multiple
    ? parsed.data.mapIds ?? []
    : parsed.data.mapId
      ? [parsed.data.mapId]
      : [];
  if (mapIdsRaw.length === 0) {
    return { ok: false, error: multiple ? 'Pick at least one map.' : 'Pick a map.' };
  }
  if (multiple && mapIdsRaw.length > apertureConfig.USER_API_DEVICE_MAX_MAPS_PER_APPROVAL) {
    return {
      ok: false,
      error: `At most ${apertureConfig.USER_API_DEVICE_MAX_MAPS_PER_APPROVAL} maps per approval.`,
    };
  }
  if (!multiple && (parsed.data.mapIds?.length ?? 0) > 0) {
    return { ok: false, error: 'This session only allows one map.' };
  }

  const sortedMapIds = [...new Set(mapIdsRaw)]
    .map((id) => BigInt(id))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const scopes = normaliseScopes(row.requestedScopes);
  const clientDef = getUserApiDeviceClient(row.client);
  const label = clientDef?.displayName ?? row.client;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + USER_API_DEFAULT_MINT_EXPIRY_DAYS * 86_400_000);

  try {
    const bundleEntries: DeviceMintBundleEntry[] = [];
    await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(apUserApiDevice)
        .set({ userId })
        .where(and(eq(apUserApiDevice.id, row.id), eq(apUserApiDevice.status, 'pending')))
        .returning({ id: apUserApiDevice.id });
      if (!claimed) throw new Error('This authorization is no longer waiting.');

      for (const mapId of sortedMapIds) {
        const [map] = await tx
          .select({ name: apMap.name, apiEnabled: apMap.apiEnabled, apiScopes: apMap.apiScopes })
          .from(apMap)
          .where(eq(apMap.id, mapId));
        if (!map) throw new Error('Map not found.');

        const liveOnMap = await tx
          .select({ n: count() })
          .from(apMapApiToken)
          .where(
            and(
              eq(apMapApiToken.userId, userId),
              eq(apMapApiToken.mapId, mapId),
              liveTokenWhere(now),
            ),
          );
        const eligibility = eligibilityForMap({
          map,
          requestedScopes: scopes,
          liveOnMap: Number(liveOnMap[0]?.n ?? 0),
          mainCanUse: await accountMainCanUseMap(userId, mapId),
        });
        if (!eligibility.eligible) {
          const err = new Error(eligibility.disabledReason ?? 'Map unavailable.');
          (err as Error & { mapName?: string }).mapName = map.name;
          throw err;
        }

        const { token, hash, prefix } = generateUserApiToken();
        const committed = await commitMapEvent({
          tx,
          mapId,
          characterId: actorCharacterId,
          kind: 'api.token_created',
          mutate: async (innerTx) =>
            mintMapApiTokenInTx(
              innerTx,
              {
                mapId,
                userId,
                label,
                scopes,
                expiresAt,
                hash,
                prefix,
                client: row.client,
              },
              now,
            ),
        });
        if (!committed.ok) throw new Error(committed.error);
        if (committed.data.kind !== 'api.token_created') throw new Error('Mint failed.');

        bundleEntries.push({
          tokenId: committed.data.tokenId,
          mapId: mapId.toString(),
          mapName: map.name,
          token,
          scopes,
          expiresAt: expiresAt.toISOString(),
        });
      }

      const primary = bundleEntries[0]!;
      const enc =
        bundleEntries.length === 1
          ? encryptToken(primary.token)
          : encryptToken(encodeDeviceMintBundle(bundleEntries));

      await tx
        .update(apUserApiDevice)
        .set({
          status: 'approved',
          approvedAt: now,
          mapId: BigInt(primary.mapId),
          approvedByCharacterId: actorCharacterId,
          mintedTokenId: BigInt(primary.tokenId),
          mintedTokenEnc: enc,
        })
        .where(eq(apUserApiDevice.id, row.id));
    });

    return {
      ok: true,
      linkedMapCount: bundleEntries.length,
      linkedMapNames: bundleEntries.map((e) => e.mapName),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not approve.';
    const mapName = err instanceof Error ? (err as Error & { mapName?: string }).mapName : undefined;
    if (mapName) {
      return {
        ok: false,
        error: `${mapName} could not be linked: ${message} No tokens were created for any map.`,
        rollback: { mapName, reason: message },
      };
    }
    return { ok: false, error: message };
  }
}