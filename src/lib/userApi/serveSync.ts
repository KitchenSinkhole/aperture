import 'server-only';
import { apertureConfig } from '../../../aperture.config';
import type { UserApiServe, UserApiTokenRecord } from '@/types';
import { resolveUserApiSyncConfig } from './syncConfig';

function weakEtag(body: unknown): string {
  return `W/"${Buffer.from(JSON.stringify(body)).toString('base64url')}"`;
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