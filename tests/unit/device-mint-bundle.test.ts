import { describe, expect, it } from 'vitest';
import {
  encodeDeviceMintBundle,
  parseDeviceMintPayload,
} from '@/lib/userApi/deviceMintBundle';

describe('device mint bundle', () => {
  it('round-trips a v1 bundle', () => {
    const enc = encodeDeviceMintBundle([
      {
        tokenId: '1',
        mapId: '7',
        mapName: 'A',
        token: 'apu_abc',
        scopes: ['map'],
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
    ]);
    const parsed = parseDeviceMintPayload(enc);
    expect(parsed.kind).toBe('bundle');
    if (parsed.kind === 'bundle') {
      expect(parsed.bundle.tokens).toHaveLength(1);
      expect(parsed.bundle.tokens[0]!.token).toBe('apu_abc');
    }
  });

  it('treats non-json as a legacy bare token', () => {
    expect(parseDeviceMintPayload('apu_legacytoken')).toEqual({
      kind: 'legacy',
      token: 'apu_legacytoken',
    });
  });
});