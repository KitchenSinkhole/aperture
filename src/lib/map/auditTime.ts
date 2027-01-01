import type { AuditView } from '@/types';

/** An instant as the wall clock of a zone shows it. */
export function auditClock(
  iso: string,
  tz: AuditView['tz'],
): { date: string; time: string; ms: string } {
  let at = new Date(iso);
  // Shifting by the offset makes the UTC text read as local time.
  if (tz === 'local') at = new Date(at.getTime() - at.getTimezoneOffset() * 60_000);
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
