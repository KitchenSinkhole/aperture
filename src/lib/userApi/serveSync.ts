import 'server-only';
import type { UserApiServe, UserApiTokenRecord } from '@/types';
import { resolveUserApiSyncConfig } from './syncConfig';

function weakEtag(body: unknown): string {
  return `W/"${Buffer.from(JSON.stringify(body)).toString('base64url')}"`;
}

/** Serves the token map's effective sync configuration for linked apps. */
export const serveUserApiSync: UserApiServe = async (_request, record) => {
  const data = resolveUserApiSyncConfig(record.map.apiSync);
  const generatedAt = new Date().toISOString();
  return {
    body: JSON.stringify({ ok: true, data, generatedAt }),
    etag: weakEtag(data),
  };
};

export function syncConfigEtag(record: UserApiTokenRecord): string {
  return weakEtag(resolveUserApiSyncConfig(record.map.apiSync));
}