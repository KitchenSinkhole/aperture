import { describe, expect, it } from 'vitest';
import {
  deviceVerificationOrigin,
  formatUserCodeForDisplay,
  normalizeUserCode,
} from '@/lib/userApi/device';

describe('deviceVerificationOrigin', () => {
  it('prefers AUTH_URL over a bind-all request origin', () => {
    expect(
      deviceVerificationOrigin(
        'http://0.0.0.0:3005/api/v1/device/start',
        'https://aperture.example.com/',
      ),
    ).toBe('https://aperture.example.com');
  });

  it('falls back to the request origin when AUTH_URL is empty', () => {
    expect(deviceVerificationOrigin('https://host.test/foo', '')).toBe('https://host.test');
  });
});

describe('device user code formatting', () => {
  it('strips spaces and hyphens for lookup', () => {
    expect(normalizeUserCode('bc df-ghjk')).toBe('BCDFGHJK');
    expect(normalizeUserCode('ABCD-EFGH')).toBe('ABCDEFGH');
  });

  it('formats stored codes as XXXX-XXXX', () => {
    expect(formatUserCodeForDisplay('ABCDEFGH')).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(formatUserCodeForDisplay('ABCDEFGH')).toBe('ABCD-EFGH');
  });
});