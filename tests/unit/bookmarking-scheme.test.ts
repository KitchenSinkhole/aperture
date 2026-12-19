import { describe, it, expect } from 'vitest';
import { bookmarkSchemeInstalled, effectiveBookmarkScheme } from '@/lib/bookmarking/scheme';
import { referenceScheme } from '@/lib/bookmarking/reference';
import localOverride from '#bookmark-local';

// Pure test for the weak-default resolution. No db.

describe('effectiveBookmarkScheme', () => {
  it.skipIf(localOverride !== null)(
    'falls back to referenceScheme when no local override is present',
    () => {
      expect(effectiveBookmarkScheme).toBe(referenceScheme);
    },
  );

  it.runIf(localOverride !== null)('resolves to the local override when present', () => {
    expect(effectiveBookmarkScheme).toBe(localOverride);
  });
});

describe('bookmarkSchemeInstalled', () => {
  it('is true exactly when a local override is present', () => {
    expect(bookmarkSchemeInstalled).toBe(localOverride !== null);
  });
});
