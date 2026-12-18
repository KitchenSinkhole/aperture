import 'server-only';
import { createHash } from 'node:crypto';
import { apertureConfig } from '../../../aperture.config';
import type { UserApiServe, UserApiTokenRecord } from '@/types';
import { resolveUserApiSyncConfig } from './syncConfig';

function weakEtag(value: unknown): string {
  const digest = createHash('sha256').update(JSON.stringify(value)).digest('base64url');
  return `W/"${digest.slice(0, 27)}"`;
}

function syncPayload(apiSync: UserApiTokenRecord['map']['apiSync']) {
  return {
    sync: resolveUserApiSyncConfig(apiSync),
    bounds: apertureConfig.USER_API_SYNC_BOUNDS,
  };
}

/** Serves the token map's effective sync configuration for linked apps. */
export const serveUserApiSync: UserApiServe = async (_request, record) => {
  const data = syncPayload(record.map.apiSync);
  const generatedAt = new Date().toISOString();
  return {
    body: JSON.stringify({ ok: true, data, generatedAt }),
    etag: weakEtag(data),
  };
};

export function syncConfigEtag(record: UserApiTokenRecord): string {
  return weakEtag(syncPayload(record.map.apiSync));
}