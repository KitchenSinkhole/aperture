import type { AuditLogRow } from '@/types';

const MAX_GAP_MS = 2000;
const MIN_EVENTS = 3;

/**
 * Split rows, in either time order, into the groups the table shows as one row each: a
 * burst of at least three neighbours alike in acting character, kind and first system,
 * each within two seconds of the last, or a single event. An event without a system is
 * always single, because nothing says what it has in common with its neighbours.
 */
export function groupAuditBursts(rows: AuditLogRow[]): AuditLogRow[][] {
  const groups: AuditLogRow[][] = [];
  let run: AuditLogRow[] = [];
  const endRun = () => {
    if (run.length >= MIN_EVENTS) groups.push(run);
    else groups.push(...run.map((row) => [row]));
    run = [];
  };
  for (const row of rows) {
    const last = run.at(-1);
    if (last && !belongTogether(last, row)) endRun();
    run.push(row);
  }
  endRun();
  return groups;
}

function belongTogether(a: AuditLogRow, b: AuditLogRow): boolean {
  return (
    a.kind === b.kind &&
    a.systemIds[0] !== undefined &&
    a.systemIds[0] === b.systemIds[0] &&
    a.source === b.source &&
    a.actor?.actingId === b.actor?.actingId &&
    Math.abs(Date.parse(a.occurredAt) - Date.parse(b.occurredAt)) <= MAX_GAP_MS
  );
}
