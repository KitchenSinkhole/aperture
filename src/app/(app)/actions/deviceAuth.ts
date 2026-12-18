'use server';

import {
  decideDeviceAuthorization,
  getDeviceSessionForUserCode,
  listDeviceApprovalMaps,
  revealDeviceMintedTokens,
} from '@/lib/userApi/device';
import { requireSession } from '@/lib/session';
import { getUserApiDeviceClient } from '../../../../aperture.config';

export async function getDeviceApprovalState(userCode: string) {
  const session = await requireSession();
  const row = await getDeviceSessionForUserCode(userCode);
  if (!row || row.status !== 'pending' || row.expiresAt <= new Date()) {
    return { ok: false as const, error: 'This code is not waiting for approval.' };
  }
  const clientDef = getUserApiDeviceClient(row.client);
  const maps = await listDeviceApprovalMaps(session.userId, row.requestedScopes, {
    includeIneligible: row.multipleMaps,
  });
  return {
    ok: true as const,
    data: {
      userCode: row.userCode,
      client: row.client,
      clientDisplayName: clientDef?.displayName ?? row.client,
      multipleMaps: row.multipleMaps,
      scopes: row.requestedScopes,
      expiresAt: row.expiresAt.toISOString(),
      maps,
    },
  };
}

export async function submitDeviceApproval(input: {
  userCode: string;
  mapId?: string;
  mapIds?: string[];
  approve: boolean;
}) {
  const session = await requireSession();
  const result = await decideDeviceAuthorization(input, session.userId, BigInt(session.characterId));
  if (!result.ok) return result;
  return {
    ok: true as const,
    data: {
      linkedMapCount: result.linkedMapCount,
      linkedMapNames: result.linkedMapNames,
    },
  };
}

export async function revealDeviceApprovalTokens(userCode: string) {
  const session = await requireSession();
  const result = await revealDeviceMintedTokens(userCode, session.userId);
  if (!result.ok) return result;
  return {
    ok: true as const,
    data: {
      tokens: result.tokens,
      token: result.token,
      mapName: result.mapName,
    },
  };
}