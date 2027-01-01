import { describe, expect, it } from 'vitest';
import { groupAuditBursts } from '@/lib/map/auditBursts';
import type { AuditLogRow } from '@/types';

const START = Date.parse('2026-12-31T20:00:00.000Z');
let nextId = 1;

function row(atMs: number, over: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    subjectType: 'signature',
    subjectId: String(nextId),
    action: 'added',
    verb: 'Added',
    noun: 'signature',
    targets: [],
    changes: [],
    note: null,
    systemIds: ['10'],
    id: String(nextId++),
    occurredAt: new Date(START + atMs).toISOString(),
    kind: 'signature.create',
    source: 'pilot',
    actor: { mainId: '1', mainName: 'Main', actingId: '2', actingName: 'Alt' },
    ...over,
  };
}

const sizes = (rows: AuditLogRow[]) => groupAuditBursts(rows).map((group) => group.length);

describe('groupAuditBursts', () => {
  it('groups three or more neighbours, not two', () => {
    expect(sizes([row(0), row(1)])).toEqual([1, 1]);
    expect(sizes([row(0), row(1), row(2)])).toEqual([3]);
    expect(groupAuditBursts([])).toEqual([]);
  });

  it('measures two seconds from the last event, not from the first', () => {
    expect(sizes([row(0), row(2000), row(4000), row(6000)])).toEqual([4]);
    expect(sizes([row(0), row(1), row(2), row(2003), row(2004)])).toEqual([3, 1, 1]);
  });

  it.each([
    ['actor', { actor: { mainId: '1', mainName: 'Main', actingId: '1', actingName: 'Main' } }],
    ['source', { source: 'automation', actor: null }],
    ['kind', { kind: 'signature.update' }],
    ['first system', { systemIds: ['11', '10'] }],
  ] satisfies [string, Partial<AuditLogRow>][])('splits on another %s', (_, other) => {
    const rows = [row(0), row(1), row(2), row(3, other), row(4, other), row(5, other), row(6)];
    expect(sizes(rows)).toEqual([3, 3, 1]);
  });

  it('ignores systems after the first', () => {
    expect(sizes([row(0), row(1, { systemIds: ['10', '11'] }), row(2)])).toEqual([3]);
  });

  it('leaves events without a system alone', () => {
    const grant = { kind: 'access.granted', systemIds: [] };
    expect(sizes([row(0, grant), row(1, grant), row(2, grant)])).toEqual([1, 1, 1]);
  });

  it('keeps automation apart from pilots while actors are hidden', () => {
    const pilot = { actor: undefined };
    const auto = { actor: undefined, source: 'automation' as const };
    const rows = [pilot, pilot, pilot, auto, auto, auto].map((over, i) => row(i, over));
    expect(sizes(rows)).toEqual([3, 3]);
  });

  it('finds the same bursts in both sort directions', () => {
    const rows = [
      ...[0, 1500, 3000].map((at) => row(at)),
      row(9000),
      ...[20_000, 20_001, 20_002, 20_003].map((at) => row(at, { kind: 'signature.delete' })),
    ];
    const ids = (groups: AuditLogRow[][]) => groups.map((group) => group.map(({ id }) => id));
    const oldestFirst = ids(groupAuditBursts(rows));
    const newestFirst = ids(groupAuditBursts(rows.toReversed()));
    expect(oldestFirst.map((group) => group.length)).toEqual([3, 1, 4]);
    expect(newestFirst.toReversed().map((group) => group.toReversed())).toEqual(oldestFirst);
  });

  it.each(['asc', 'desc'])('joins a burst split between two pages, sorted %s', (sort) => {
    const burst = [0, 1, 2, 3].map((at) => row(at));
    const ordered = sort === 'asc' ? burst : burst.toReversed();
    const first = ordered.slice(0, 2);
    expect(sizes(first)).toEqual([1, 1]);
    expect(groupAuditBursts([...first, ...ordered.slice(2)])).toEqual([ordered]);
  });
});
