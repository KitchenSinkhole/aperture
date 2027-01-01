import { describe, expect, it } from 'vitest';
import {
  AUDIT_DEFAULT_QUERY,
  AUDIT_RANGE_PRESETS,
  auditActorFilter,
  auditCursor,
  auditFilterBeingTyped,
  auditRangeBounds,
  parseAuditCursor,
  parseAuditQuery,
  parseAuditView,
  serializeAuditQuery,
  serializeAuditView,
  toggleAuditFilter,
  withAuditFilter,
  withAuditText,
} from '@/lib/map/auditQuery';
import { AUDIT_FIELD_LABELS } from '@/lib/map/auditDescribe';
import type { AuditFieldKey, AuditQuery, AuditView } from '@/types';

function parsed(q: string): AuditQuery {
  const { query, errors } = parseAuditQuery(q);
  expect(errors, q).toEqual([]);
  return query;
}

function errorTokens(q: string): string[] {
  return parseAuditQuery(q).errors.map((e) => e.token);
}

function view(search: string): AuditView {
  const result = parseAuditView(new URLSearchParams(search));
  expect(result.errors, search).toEqual([]);
  return result.view;
}

const DEFAULT_VIEW: AuditView = {
  q: AUDIT_DEFAULT_QUERY,
  range: { preset: '24h' },
  sort: 'desc',
  tz: 'eve',
  group: true,
  event: null,
};

describe('parseAuditQuery', () => {
  it('reads every key', () => {
    expect(
      parsed('actor:Sable system:J105961 sig:HJK type:note action:added field:mass source:pilot'),
    ).toEqual({
      filters: [
        { key: 'actor', value: 'Sable', exclude: false },
        { key: 'system', value: 'J105961', exclude: false },
        { key: 'sig', value: 'HJK', exclude: false },
        { key: 'type', value: 'note', exclude: false },
        { key: 'action', value: 'added', exclude: false },
        { key: 'field', value: 'mass', exclude: false },
        { key: 'source', value: 'pilot', exclude: false },
      ],
      text: [],
    });
  });

  it('reads quoted values, with escapes', () => {
    expect(parsed('actor:"Sable Rourke" rolled').filters).toEqual([
      { key: 'actor', value: 'Sable Rourke', exclude: false },
    ]);
    expect(parsed('system:"the \\"back\\" door \\\\ C:\\x"').filters[0]!.value).toBe(
      'the "back" door \\ C:\\x',
    );
    expect(parsed('system:5"').filters[0]!.value).toBe('5"');
  });

  it('excludes filters, not free text', () => {
    expect(parsed('-source:automation -actor:"Sable Rourke" -331')).toEqual({
      filters: [
        { key: 'source', value: 'automation', exclude: true },
        { key: 'actor', value: 'Sable Rourke', exclude: true },
      ],
      text: ['-331'],
    });
  });

  it('keeps repeated keys in order', () => {
    expect(parsed('type:system type:note -type:map').filters).toEqual([
      { key: 'type', value: 'system', exclude: false },
      { key: 'type', value: 'note', exclude: false },
      { key: 'type', value: 'map', exclude: true },
    ]);
  });

  it('collects free text anywhere, with quoted phrases whole', () => {
    expect(parsed('  B274 type:note "combat site"\tHek ')).toEqual({
      filters: [{ key: 'type', value: 'note', exclude: false }],
      text: ['B274', 'combat site', 'Hek'],
    });
    expect(parsed('20:06 "is:flagged"').text).toEqual(['20:06', 'is:flagged']);
    expect(parsed('')).toEqual({ filters: [], text: [] });
    expect(parsed(' "" ')).toEqual({ filters: [], text: [] });
  });

  it('ignores case in keys and closed values only', () => {
    expect(parsed('TYPE:Note Actor:Sable HEK')).toEqual({
      filters: [
        { key: 'type', value: 'note', exclude: false },
        { key: 'actor', value: 'Sable', exclude: false },
      ],
      text: ['HEK'],
    });
  });

  it('takes every field by key and by label', () => {
    for (const [key, label] of Object.entries(AUDIT_FIELD_LABELS) as [AuditFieldKey, string][]) {
      const expected = [{ key: 'field', value: key, exclude: false }];
      expect(parsed(`field:${key}`).filters).toEqual(expected);
      expect(parsed(`field:"${label}"`).filters).toEqual(expected);
    }
  });

  it('reports unknown keys and keeps them out of the query', () => {
    const { query, errors } = parseAuditQuery('is:unusual -who:"Sable Rourke" constructor:x Hek');
    expect(errors.map((e) => e.token)).toEqual([
      'is:unusual',
      '-who:"Sable Rourke"',
      'constructor:x',
    ]);
    expect(errors[0]!.message).toContain('Unknown filter "is"');
    expect(query).toEqual({ filters: [], text: ['Hek'] });
  });

  it('reports missing values, values outside a closed list and unclosed quotes', () => {
    expect(errorTokens('actor: Sable')).toEqual(['actor:']);
    expect(errorTokens('actor:""')).toEqual(['actor:""']);
    expect(errorTokens('type:wormhole action:add source:bot field:colour')).toEqual([
      'type:wormhole',
      'action:add',
      'source:bot',
      'field:colour',
    ]);
    expect(errorTokens('type:note actor:"Sable Ro')).toEqual(['actor:"Sable Ro']);
    expect(errorTokens('"combat site\\"')).toEqual(['"combat site\\"']);
  });
});

describe('serializeAuditQuery', () => {
  it('writes filters first and quotes only where needed', () => {
    expect(serializeAuditQuery(parsed('hek  actor:"Sable" -FIELD:"leads to" system:"A B"'))).toBe(
      'actor:Sable -field:leads_to system:"A B" hek',
    );
    expect(serializeAuditQuery(parsed(AUDIT_DEFAULT_QUERY))).toBe(AUDIT_DEFAULT_QUERY);
    expect(serializeAuditQuery({ filters: [], text: [] })).toBe('');
  });

  it('round-trips awkward values as filters and as free text', () => {
    const values = [
      'Hek',
      'Sable Rourke',
      '"',
      '"quoted"',
      'a"b',
      'a "b" c',
      '\\',
      'end\\',
      'two words\\',
      '\\"',
      '-',
      '-x',
      '-"x y"',
      'is:x',
      '-type:note',
      'type:',
      '20:06',
      'non\u00a0breaking',
      "O'Neill",
    ];
    for (const a of values) {
      for (const b of values) {
        const query: AuditQuery = {
          filters: [
            { key: 'actor', value: a, exclude: true },
            { key: 'system', value: b, exclude: false },
          ],
          text: [b, a],
        };
        expect(parsed(serializeAuditQuery(query))).toEqual(query);
      }
    }
  });
});

describe('editing a query', () => {
  const edited = (q: string, edit: (query: AuditQuery) => AuditQuery) =>
    serializeAuditQuery(edit(parsed(q)));

  it('adds a filter once and replaces its opposite', () => {
    const sable = { key: 'actor', value: 'Sable Rourke', exclude: false } as const;
    expect(edited(AUDIT_DEFAULT_QUERY, (q) => withAuditFilter(q, sable))).toBe(
      '-source:automation actor:"Sable Rourke"',
    );
    expect(edited('-actor:"sable rourke" actor:Ket hek', (q) => withAuditFilter(q, sable))).toBe(
      'actor:Ket actor:"Sable Rourke" hek',
    );
    const query = parsed('actor:"sable rourke"');
    expect(withAuditFilter(query, sable)).toBe(query);
  });

  it('toggles a filter', () => {
    const shown = { key: 'source', value: 'automation', exclude: false } as const;
    const hidden = { ...shown, exclude: true };
    expect(edited('hek', (q) => toggleAuditFilter(q, hidden))).toBe('-source:automation hek');
    expect(edited(AUDIT_DEFAULT_QUERY, (q) => toggleAuditFilter(q, hidden))).toBe('');
    expect(edited(AUDIT_DEFAULT_QUERY, (q) => toggleAuditFilter(q, shown))).toBe(
      'source:automation',
    );
    const note = { key: 'type', value: 'note', exclude: false } as const;
    expect(edited('type:note type:map type:note', (q) => toggleAuditFilter(q, note))).toBe(
      'type:map',
    );
  });

  it('adds a phrase once', () => {
    expect(edited('type:note', (q) => withAuditText(q, 'Scout rota '))).toBe(
      'type:note "Scout rota"',
    );
    const query = parsed('"scout rota"');
    expect(withAuditText(query, 'Scout rota')).toBe(query);
    expect(withAuditText(query, ' ')).toBe(query);
  });

  it('names whoever made an event', () => {
    const actor = { mainId: '1', mainName: 'Sable Rourke', actingId: '2', actingName: 'Alt' };
    expect(auditActorFilter({ source: 'pilot', actor })).toEqual({
      key: 'actor',
      value: 'Sable Rourke',
      exclude: false,
    });
    expect(auditActorFilter({ source: 'automation', actor: null }, true)).toEqual({
      key: 'source',
      value: 'automation',
      exclude: true,
    });
    expect(auditActorFilter({ source: 'pilot' })).toBeNull();
  });
});

describe('auditFilterBeingTyped', () => {
  it.each([
    ['actor:', 'actor', '', false, 0],
    ['hek -System:J1', 'system', 'J1', true, 4],
    ['"a b" sig:"KV', 'sig', 'KV', false, 6],
    ['actor:"Sable Rou', 'actor', 'Sable Rou', false, 0],
    ['actor:"Sable "', 'actor', 'Sable', false, 0],
  ])('reads the filter at the end of %j', (q, key, typed, exclude, start) => {
    expect(auditFilterBeingTyped(q)).toEqual({ key, typed, exclude, start });
  });

  it.each(['', 'act', 'actor:Sable ', 'actor:Sable hek', 'type:no', '"see actor:Sable'])(
    'finds none in %j',
    (q) => expect(auditFilterBeingTyped(q)).toBeNull(),
  );
});

describe('audit view parameters', () => {
  it('tells an absent q from an empty one', () => {
    expect(view('')).toEqual(DEFAULT_VIEW);
    expect(view('q=')).toEqual({ ...DEFAULT_VIEW, q: '' });
    expect(serializeAuditView(DEFAULT_VIEW).toString()).toBe('');
    expect(serializeAuditView({ ...DEFAULT_VIEW, q: '' }).toString()).toBe('q=');
  });

  it('round-trips a full view', () => {
    const full: AuditView = {
      q: 'actor:"Sable Rourke" -source:automation 50% a+b&c=d',
      range: { from: '2026-12-31T19:00:00.000Z', to: '2026-12-31T20:30:00.000Z' },
      sort: 'asc',
      tz: 'local',
      group: false,
      event: '2031211',
    };
    expect(view(serializeAuditView(full).toString())).toEqual(full);
  });

  it('round-trips every preset', () => {
    expect(AUDIT_RANGE_PRESETS).toEqual(['15m', '1h', '3h', '6h', '24h', '3d', '7d', '30d', 'all']);
    for (const preset of AUDIT_RANGE_PRESETS) {
      const params = serializeAuditView({ ...DEFAULT_VIEW, range: { preset } });
      expect(params.get('range')).toBe(preset === '24h' ? null : preset);
      expect(view(params.toString()).range).toEqual({ preset });
    }
  });

  it('prefers from and to over a preset, normalised to UTC', () => {
    const params = new URLSearchParams({
      range: '7d',
      from: '2026-12-31T20:00:00+01:00',
      to: '2026-12-31T20:30:00Z',
    });
    const { range } = view(params.toString());
    expect(range).toEqual({ from: '2026-12-31T19:00:00.000Z', to: '2026-12-31T20:30:00.000Z' });
    expect(serializeAuditView({ ...DEFAULT_VIEW, range }).has('range')).toBe(false);
  });

  it.each([
    'yesterday',
    '',
    '2026-12-31',
    '2026-12-31T20:00:00',
    '2026-02-30T20:00:00Z',
    '2026-12-31T25:00:00Z',
    '1798747200000',
    '0000-01-01T00:00:00Z',
    '9999-12-31T23:59:59-01:00',
  ])('rejects %j as an instant', (bad) => {
    const good = '2026-12-31T20:00:00Z';
    for (const [from, to, token] of [
      [bad, good, `from=${bad}`],
      [good, bad, `to=${bad}`],
    ] as const) {
      const result = parseAuditView(new URLSearchParams({ from, to }));
      expect(result.errors.map((e) => e.token)).toEqual([token]);
      expect(result.view.range).toEqual({ preset: '24h' });
    }
  });

  it('takes an offset that ends in the last moment of year 9999', () => {
    const range = { from: '2026-12-31T20:00:00Z', to: '9999-12-31T22:59:59.999-01:00' };
    const result = parseAuditView(new URLSearchParams(range));
    expect(result.errors).toEqual([]);
    expect(result.view.range).toMatchObject({ to: '9999-12-31T23:59:59.999Z' });
  });

  it('rejects half a range and a reversed one', () => {
    const half = parseAuditView(new URLSearchParams({ from: '2026-12-31T20:00:00Z' }));
    expect(half.errors.map((e) => e.token)).toEqual(['to']);
    const reversed = parseAuditView(
      new URLSearchParams({ from: '2026-12-31T20:00:00Z', to: '2026-12-31T19:00:00Z' }),
    );
    expect(reversed.errors).toHaveLength(1);
    expect(reversed.view.range).toEqual({ preset: '24h' });
  });

  it('carries the range a zoom started from', () => {
    const bar = { from: '2026-12-31T19:00:00.000Z', to: '2026-12-31T19:00:59.999Z' };
    const outer = { from: '2026-12-31T18:00:00.000Z', to: '2026-12-31T20:30:00.999Z' };
    for (const zoomedFrom of [{ preset: '24h' }, { preset: 'all' }, outer] as const) {
      const range = { ...bar, zoomedFrom };
      expect(view(serializeAuditView({ ...DEFAULT_VIEW, range }).toString()).range).toEqual(range);
    }
    for (const bad of ['2w', '', `${outer.to}/${outer.from}`, outer.from, `${outer.from}/soon`]) {
      const result = parseAuditView(new URLSearchParams({ ...bar, zoomed: bad }));
      expect(result.errors.map((e) => e.token)).toEqual([`zoomed=${bad}`]);
      expect(result.view.range).toEqual(bar);
    }
  });

  it('reports other unreadable parameters and falls back to their defaults', () => {
    const result = parseAuditView(
      new URLSearchParams('range=2w&sort=up&tz=utc&group=no&event=abc'),
    );
    expect(result.errors.map((e) => e.token)).toEqual([
      'range=2w',
      'sort=up',
      'tz=utc',
      'group=no',
      'event=abc',
    ]);
    expect(result.view).toEqual(DEFAULT_VIEW);
  });
});

describe('auditRangeBounds', () => {
  const now = new Date('2027-01-01T12:00:00.000Z');

  it('counts a preset back from now and leaves it open-ended', () => {
    expect(auditRangeBounds({ preset: '15m' }, now)).toEqual({
      from: new Date('2027-01-01T11:45:00.000Z'),
      to: null,
    });
    expect(auditRangeBounds({ preset: '30d' }, now).from).toEqual(
      new Date('2026-12-02T12:00:00.000Z'),
    );
    expect(auditRangeBounds({ preset: 'all' }, now)).toEqual({ from: null, to: null });
  });

  it('uses a custom range as given', () => {
    const range = { from: '2026-12-31T19:00:00.000Z', to: '2026-12-31T20:30:00.000Z' };
    expect(auditRangeBounds(range, now)).toEqual({
      from: new Date(range.from),
      to: new Date(range.to),
    });
  });
});

describe('auditCursor', () => {
  it('round-trips a position, up to the largest event id', () => {
    for (const id of ['0', '41', '9223372036854775807']) {
      const position = { occurredAt: '2026-12-31T20:06:41.123Z', id };
      expect(parseAuditCursor(auditCursor(position))).toEqual(position);
    }
  });

  it.each([
    '',
    '41',
    '2026-12-31T20:06:41.123Z',
    'yesterday_41',
    '2026-12-31T20:06:41.123Z_-1',
    '2026-12-31T20:06:41.123Z_9223372036854775808',
    '2026-12-31T20:06:41.123Z_41_2',
    '9999-12-31T23:59:59-01:00_41',
  ])('refuses %o', (cursor) => {
    expect(parseAuditCursor(cursor)).toBeNull();
  });
});
