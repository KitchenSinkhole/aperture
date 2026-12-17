import type { ApiScope } from '@/types';

export type DeviceMintBundleEntry = {
  tokenId: string;
  mapId: string;
  mapName: string;
  token: string;
  scopes: ApiScope[];
  expiresAt: string | null;
};

export type DeviceMintBundleV1 = {
  v: 1;
  tokens: DeviceMintBundleEntry[];
};

export function encodeDeviceMintBundle(entries: DeviceMintBundleEntry[]): string {
  const payload: DeviceMintBundleV1 = { v: 1, tokens: entries };
  return JSON.stringify(payload);
}

/** Parses encrypted device mint payload: JSON bundle v1 or a legacy bare bearer token. */
export function parseDeviceMintPayload(
  plaintext: string,
): { kind: 'bundle'; bundle: DeviceMintBundleV1 } | { kind: 'legacy'; token: string } {
  if (plaintext.startsWith('{')) {
    try {
      const parsed = JSON.parse(plaintext) as DeviceMintBundleV1;
      if (parsed?.v === 1 && Array.isArray(parsed.tokens)) {
        return { kind: 'bundle', bundle: parsed };
      }
    } catch {
      // fall through to legacy
    }
  }
  return { kind: 'legacy', token: plaintext };
}