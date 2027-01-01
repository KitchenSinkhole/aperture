import { toAuditInstant } from '@/lib/map/auditQuery';
import type { AuditRange, AuditSpan, AuditSummary, AuditView } from '@/types';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** What a wall clock shows: `2026-12-31`, `20:06:41` and `774`. */
export type AuditClock = { date: string; time: string; ms: string };

/** An instant as the wall clock of a zone shows it. */
export function auditClock(iso: string, tz: AuditView['tz']): AuditClock {
  let at = new Date(iso);
  // Shifting by the offset makes the UTC text read as local time.
  if (tz === 'local') at = new Date(at.getTime() - at.getTimezoneOffset() * MINUTE);
  const text = at.toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 19), ms: text.slice(20, 23) };
}

/** The browser's offset from UTC at an instant: `UTC+2`, `UTC-3:30`. */
export function localUtcOffset(iso: string): string {
  const minutes = -new Date(iso).getTimezoneOffset();
  const rest = Math.abs(minutes) % 60;
  const hours = Math.floor(Math.abs(minutes) / 60);
  return `UTC${minutes < 0 ? '-' : '+'}${hours}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
}

/**
 * The instant at which a zone's wall clock shows this. Seconds may be left out. Null when
 * it never does: a date that does not exist, or a local time skipped as the clocks go
 * forward. As they go back a local time comes twice, and `pick` says which one is meant.
 */
export function auditInstant(
  { date, time, ms }: AuditClock,
  tz: AuditView['tz'],
  pick: 'first' | 'last' = 'first',
): string | null {
  const [, hours, minutes, seconds = '00'] =
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time.trim()) ?? [];
  if (hours === undefined) return null;
  const wanted = `${date.trim()}T${hours.padStart(2, '0')}:${minutes}:${seconds}.${ms}Z`;
  if (toAuditInstant(wanted) === null) return null;

  const asUtc = Date.parse(wanted);
  // The offsets in force around the time. They differ only next to a change of the clocks.
  const offsets =
    tz === 'eve'
      ? [0]
      : [asUtc - DAY, asUtc + DAY].map((at) => new Date(at).getTimezoneOffset() * MINUTE);
  const matches = offsets
    .map((offset) => asUtc + offset)
    .filter((at) => {
      const shown = auditClock(new Date(at).toISOString(), tz);
      return `${shown.date}T${shown.time}.${shown.ms}Z` === wanted;
    });
  if (matches.length === 0) return null;
  const at = pick === 'first' ? Math.min(...matches) : Math.max(...matches);
  return toAuditInstant(new Date(at).toISOString());
}

const DISCORD_TIME = /<t:(\d{1,11})(?::\w)?>/;
/**
 * Groups: 1 year, 2 separator, 3 month, 4 day, 5 time, 6 fraction, 7 zone name, 8 offset. An
 * offset may have a real minus sign, and `-5,000` is an amount.
 */
const WRITTEN_TIME =
  /(?<!\d)(\d{4})([-./])(\d{1,2})\2(\d{1,2})(?:T|\s+)(\d{1,2}:\d{2}(?::\d{2})?)(?:[.,](\d{1,9}))?(?![\d:])\s*[([]?(?:(Z|UTC|GMT|EVE)\b)?\s*([+\-\u2212](?:\d{4}|\d{1,2}(?::\d{2})?)(?!\w|[.,]\d))?/i;
/** AM or PM after a time, which is read as a 24-hour one. */
const HALF_DAY = /^[ap]\.?\s?m\b/i;
/**
 * A zone whose offset the text does not give: `CET`, `ET` or `Europe/Warsaw`. Listed, because
 * a log line has other short words there, such as `LOG` or `POST`. A system can be named `ET-5AB`.
 * Any case counts, so the words `west` and `met` are refused too: no answer beats a wrong time.
 */
const NAMED_ZONE =
  /^(?:(?:A[CEKW]?|C|E|H|I|M|N|NZ|P)[SD]T|[CEMP]T|(?:CE|EE|WE|B|J|K|S|SA|PH)ST|CET|EET|WET|MET|MSK|TRT|[CEW]AT|WIT|WITA|WIB|PKT|HKT|SGT|ICT|BRT|ART|CLT|CHST|UT)(?!\w|-\w*[a-z])|^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[a-z]/i;
/** The furthest a zone is from UTC. */
const MAX_OFFSET = 14 * 60;

/**
 * The first instant named in pasted text: a Discord timestamp, or a date and time as ISO,
 * a log line or a killmail writes it. Without a zone of its own it is read in `tz`, except
 * that a date with dots is how the game writes EVE time. Null for an offset no zone has, and
 * for a zone known only by name or a 12-hour clock, which would give another time.
 */
export function parseAuditMoment(text: string, tz: AuditView['tz']): string | null {
  const discord = DISCORD_TIME.exec(text);
  if (discord) return toAuditInstant(new Date(Number(discord[1]) * 1000).toISOString());

  const written = WRITTEN_TIME.exec(text);
  if (!written) return null;
  const [, year, separator, month, day, time, fraction = '', zone, offset] = written;
  const clock = {
    date: `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`,
    time: time!,
    ms: fraction.slice(0, 3).padEnd(3, '0'),
  };
  if (offset !== undefined) {
    const utc = auditInstant(clock, 'eve');
    const minutes = offsetMinutes(offset);
    if (utc === null || minutes === null) return null;
    return toAuditInstant(new Date(Date.parse(utc) - minutes * MINUTE).toISOString());
  }
  const rest = text.slice(written.index + written[0].length);
  if (zone === undefined && (HALF_DAY.test(rest) || NAMED_ZONE.test(rest))) return null;
  return auditInstant(clock, zone !== undefined || separator === '.' ? 'eve' : tz);
}

/** Minutes ahead of UTC for `+1`, `-03`, `+0530` or `-3:30`. Null when no zone has it. */
function offsetMinutes(offset: string): number | null {
  const [, hours, minutes = '0'] = /^.(\d{1,2}):?(\d{2})?$/.exec(offset)!;
  const size = Number(hours) * 60 + Number(minutes);
  if (Number(minutes) > 59 || size > MAX_OFFSET) return null;
  return offset.startsWith('+') ? size : -size;
}

/** The range from some minutes before an instant to as many after it. */
export function auditSpanAround(iso: string, minutes: number): AuditSpan {
  const at = Date.parse(iso);
  return {
    from: new Date(Math.max(0, at - minutes * MINUTE)).toISOString(),
    to: new Date(at + minutes * MINUTE).toISOString(),
  };
}

/** The range that holds exactly the events one bucket of a summary counts. */
export function auditBucketSpan(
  { bucketSeconds, now }: Pick<AuditSummary, 'bucketSeconds'> & { now: string },
  start: string,
  range: AuditRange,
): AuditSpan {
  // A range is inclusive at both ends, so this one stops short of the next bucket. The
  // last bucket can reach past the end of what was counted.
  const last = new Date(Date.parse(start) + bucketSeconds * 1000 - 1).toISOString();
  const end = 'preset' in range ? now : range.to;
  return { from: start, to: last < end ? last : end };
}
