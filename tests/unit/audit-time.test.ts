import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  auditBucketSpan,
  auditClock,
  auditInstant,
  auditSpanAround,
  localUtcOffset,
  parseAuditMoment,
} from '@/lib/map/auditTime';

const INSTANT = '2026-12-31T22:06:41.774Z';
const browserOffset = (minutes: number) =>
  vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-minutes);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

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

describe('typed times in a zone that changes its clocks', () => {
  const at = (date: string, time: string, ms = '000') => ({ date, time, ms });
  // UTC+1, and UTC+2 from 2027-03-28 01:00 to 2027-10-31 01:00 UTC.
  const inWarsaw = () => {
    vi.stubEnv('TZ', 'Europe/Warsaw');
    expect(new Date('2027-07-01T00:00:00Z').getTimezoneOffset()).toBe(-120);
  };

  it('reads each end of a range with the offset in force there', () => {
    inWarsaw();
    expect(auditInstant(at('2027-03-28', '01:30:00'), 'local')).toBe('2027-03-28T00:30:00.000Z');
    expect(auditInstant(at('2027-03-28', '03:30:00', '999'), 'local', 'last')).toBe(
      '2027-03-28T01:30:00.999Z',
    );
    expect(auditInstant(at('2027-10-30', '12:00:00'), 'local')).toBe('2027-10-30T10:00:00.000Z');
    expect(auditInstant(at('2027-10-31', '12:00:00'), 'local')).toBe('2027-10-31T11:00:00.000Z');
  });

  it('refuses a local time the clocks skip, which EVE time has', () => {
    inWarsaw();
    const skipped = at('2027-03-28', '02:30:00');
    expect(auditInstant(skipped, 'local')).toBeNull();
    expect(auditInstant(skipped, 'eve')).toBe('2027-03-28T02:30:00.000Z');
  });

  it('can name either of the two times a repeated hour shows', () => {
    inWarsaw();
    const twice = at('2027-10-31', '02:30:00');
    expect(auditInstant(twice, 'local', 'first')).toBe('2027-10-31T00:30:00.000Z');
    expect(auditInstant(twice, 'local', 'last')).toBe('2027-10-31T01:30:00.000Z');
  });

  it.each(['eve', 'local'] as const)('reads back what it shows, in %s', (tz) => {
    inWarsaw();
    for (const iso of ['2027-03-28T00:59:59.999Z', '2027-03-28T01:00:00.000Z', INSTANT]) {
      expect(auditInstant(auditClock(iso, tz), tz)).toBe(iso);
    }
  });

  it('lets seconds be left out and refuses what is no time', () => {
    expect(auditInstant(at(' 2026-12-31', '9:05 '), 'eve')).toBe('2026-12-31T09:05:00.000Z');
    for (const [date, time] of [
      ['2026-02-30', '10:00:00'],
      ['2026-12-31', '24:00:00'],
      ['2026-12-31', '10:60'],
      ['2026-12-31', ''],
      ['31/12/2026', '10:00'],
      ['1969-12-31', '10:00'],
    ] as const) {
      expect(auditInstant(at(date, time), 'eve')).toBeNull();
    }
  });
});

describe('a pasted moment', () => {
  it.each([
    // No zone of its own, so read in the selected one, which is UTC+2 here.
    ['2026-12-31 20:06:41', '2026-12-31T18:06:41.000Z'],
    ['2026-12-31 20:06', '2026-12-31T18:06:00.000Z'],
    ['2026-12-31 20:06:41.774', '2026-12-31T18:06:41.774Z'],
    // As the game, a killmail and a log line write EVE time.
    ['[ 2026.12.31 20:06:41 ] (notify) Jumping', '2026-12-31T20:06:41.000Z'],
    ['2026.12.31 20:06', '2026-12-31T20:06:00.000Z'],
    ['2026-12-31 20:06:41 EVE', '2026-12-31T20:06:41.000Z'],
    ['at 2026-12-31T20:06:41.7745Z: removed', '2026-12-31T20:06:41.774Z'],
    ['2026-12-31T20:06:41-03:30', '2026-12-31T23:36:41.000Z'],
    // An offset counts from UTC however it is written, as the detail panel's Local line does.
    ['2026-12-31 16:36:41.774 (UTC-3:30)', '2026-12-31T20:06:41.774Z'],
    ['2026-12-31 21:06:41 UTC+1', '2026-12-31T20:06:41.000Z'],
    ['2026-12-31 21:06:41 GMT +01:00', '2026-12-31T20:06:41.000Z'],
    ['2026-12-31 15:06:41 UTC\u22125', '2026-12-31T20:06:41.000Z'],
    ['2026.12.31 21:06:41 (+1)', '2026-12-31T20:06:41.000Z'],
    ['2026-12-31 20:06:41.774+00 LOG: done', '2026-12-31T20:06:41.774Z'],
    ['2026-12-31 21:06:41+01, then', '2026-12-31T20:06:41.000Z'],
    ['2026-12-31T21:06:41+0100', '2026-12-31T20:06:41.000Z'],
    ['2026-12-31 20:06:41 (UTC)', '2026-12-31T20:06:41.000Z'],
    // A signed number that is no offset.
    ['2026-12-31 20:06:41 -5,000 ISK', '2026-12-31T18:06:41.000Z'],
    ['2026-12-31 20:06-21:30', null],
    ['2026-12-31 20:06:41 UTC+1:75', null],
    // A zone known only by name, or a 12-hour clock, would otherwise be read as another time.
    ['2026-12-31 21:06:41.774 CET [123] LOG:  x', null],
    ['2026-12-31 15:06:41 (EST)', null],
    ['2026-12-31 15:06 et', null],
    ['2026.12.31 21:06:41 CET', null],
    ['2026-12-31 21:06:41 Europe/Warsaw', null],
    ['2026-12-31 8:06:41 PM', null],
    ['2026-12-31 8:06:41.774pm UTC', null],
    ['2026-12-31 8:06 a.m.', null],
    ['2026-12-31 21:06:41 GMT+0100 (CET)', '2026-12-31T20:06:41.000Z'],
    // A word spelled like a zone may be one, in any case. A zone before it settles the time.
    ['2026-12-31 20:06 west hole', null],
    ['2026-12-31 20:06 met them', null],
    ['2026-12-31 20:06 EVE west hole', '2026-12-31T20:06:00.000Z'],
    ['2026-12-31 20:06 western hole', '2026-12-31T18:06:00.000Z'],
    // Other words after the time say nothing about it.
    ['2026-12-31 20:06:41 LOG: done', '2026-12-31T18:06:41.000Z'],
    ['2026-12-31 20:06:41.774 INFO started', '2026-12-31T18:06:41.774Z'],
    ['2026-12-31 20:06:41 POST /api', '2026-12-31T18:06:41.000Z'],
    ['2026-12-31 20:06 ET-5AB removed', '2026-12-31T18:06:00.000Z'],
    ['2026-12-31 20:06 Amarr', '2026-12-31T18:06:00.000Z'],
    ['it was <t:1798747601:F>', '2026-12-31T20:06:41.000Z'],
    ['yesterday', null],
    ['2026-02-30 20:06:41', null],
    ['2026-12-31 20:06:411', null],
  ])('reads %s', (text, iso) => {
    vi.stubEnv('TZ', 'Africa/Cairo');
    expect(new Date(INSTANT).getTimezoneOffset()).toBe(-120);
    expect(parseAuditMoment(text, 'local')).toBe(iso);
  });

  it('spans as long before as after', () => {
    expect(auditSpanAround(INSTANT, 5)).toEqual({
      from: '2026-12-31T22:01:41.774Z',
      to: '2026-12-31T22:11:41.774Z',
    });
  });
});

describe('the range of a histogram bar', () => {
  const summary = { bucketSeconds: 60, now: '2026-12-31T20:01:30.500Z' };

  it('ends just before the next bar', () => {
    expect(auditBucketSpan(summary, '2026-12-31T20:00:00.000Z', { preset: '1h' })).toEqual({
      from: '2026-12-31T20:00:00.000Z',
      to: '2026-12-31T20:00:59.999Z',
    });
  });

  it('ends with the range in the last bar, or with the count for a preset', () => {
    const start = '2026-12-31T20:01:00.000Z';
    expect(auditBucketSpan(summary, start, { preset: '1h' }).to).toBe(summary.now);
    const range = { from: '2026-12-31T19:00:00.000Z', to: '2026-12-31T20:01:10.000Z' };
    expect(auditBucketSpan(summary, start, range).to).toBe(range.to);
  });
});
