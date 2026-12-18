import { describe, expect, it } from 'vitest';
import { userApiActionResult } from '@/lib/userApi/mutationHelpers';

describe('userApiActionResult', () => {
  it('maps helper not-found text to 404 not_found', () => {
    const out = userApiActionResult({ ok: false, error: 'Connection not found on map.' });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.status).toBe(404);
      expect(out.code).toBe('not_found');
    }
  });

  it('maps other failures to 400 invalid_request', () => {
    const out = userApiActionResult({ ok: false, error: 'Cannot remove a locked system.' });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.status).toBe(400);
      expect(out.code).toBe('invalid_request');
      expect(out.error).toContain('locked');
    }
  });
});