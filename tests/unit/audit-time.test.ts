import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditClock, localUtcOffset } from '@/lib/map/auditTime';

const INSTANT = '2026-12-31T22:06:41.774Z';
const browserOffset = (minutes: number) =>
  vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-minutes);

afterEach(() => vi.restoreAllMocks());

describe('audit times', () => {
  it('reads EVE time whatever the browser zone', () => {
    browserOffset(120);
    expect(auditClock(INSTANT, 'eve')).toEqual({ date: '2026-12-31', time: '22:06:41', ms: '774' });
  });

  it.each([
    [120, { date: '2027-01-01', time: '00:06:41', ms: '774' }, 'UTC+2'],
    [-210, { date: '2026-12-31', time: '18:36:41', ms: '774' }, 'UTC-3:30'],
    [0, { date: '2026-12-31', time: '22:06:41', ms: '774' }, 'UTC+0'],
  ])('reads local time %i minutes from UTC', (offset, clock, label) => {
    browserOffset(offset);
    expect(auditClock(INSTANT, 'local')).toEqual(clock);
    expect(localUtcOffset(INSTANT)).toBe(label);
  });
});
