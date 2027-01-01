import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getBlackoutStatus, isBlackedOut } from '@/lib/auth/blackout';
import { auditTargetText } from '@/lib/map/auditDescribe';
import { queryAuditLog, readAuditRequest } from '@/lib/map/auditFeed';
import { AUDIT_EXPORT_LIMIT, auditActorName } from '@/lib/map/auditQuery';
import { auditClock } from '@/lib/map/auditTime';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import type { AuditLogRow, AuditQueryError } from '@/types';
import { requireMapCapability } from '../../../utils';

/**
 * GET /api/map/[mapId]/audit/export
 * The audit log of a view as a file: `q`, `range` or `from` + `to`, and `sort`, as the
 * page URL carries them, plus `format`. Read-only, gated by the `audit_view` capability.
 */

export const runtime = 'nodejs';

const FORMATS = ['csv', 'json'];

export const GET = withApiMetrics(
  '/api/map/:mapId/audit/export',
  async function GET(request: NextRequest, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapCapability(rawMapId, session, 'audit_view');
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }

    const now = new Date();
    const sp = request.nextUrl.searchParams;
    const view = readAuditRequest(sp, now);
    const errors: AuditQueryError[] = view.ok ? [] : [...view.errors];
    const format = sp.get('format') ?? '';
    if (!FORMATS.includes(format)) {
      errors.push({ token: `format=${format}`, message: `Use one of: ${FORMATS.join(', ')}.` });
    }
    if (!view.ok || errors.length > 0) {
      const error = errors.map((e) => `${e.token}: ${e.message}`).join(' ');
      return Response.json({ ok: false, error, errors }, { status: 400 });
    }

    const hideActors = isBlackedOut(await getBlackoutStatus(session!.userId));
    const { rows, nextCursor } = await queryAuditLog({
      ...view.request,
      mapId: guard.mapId,
      hideActors,
      limit: AUDIT_EXPORT_LIMIT,
    });

    const name = `aperture-audit-${guard.mapId}-${now.toISOString().slice(0, 10)}.${format}`;
    const headers = { 'Content-Disposition': `attachment; filename="${name}"` };
    if (format === 'csv') {
      return new Response(toCsv(rows, hideActors), {
        headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' },
      });
    }
    return Response.json(
      {
        now: now.toISOString(),
        ...(hideActors && { actorsHidden: true }),
        isComplete: nextCursor === null,
        rows,
      },
      { headers },
    );
  },
);

type Column = [title: string, cell: (row: AuditLogRow) => string];

const ACTOR_COLUMNS: Column[] = [
  ['Actor', (row) => (row.source === 'automation' ? '' : auditActorName(row))],
  ['Acting as', ({ actor }) => actor?.actingName ?? ''],
];

function toCsv(rows: AuditLogRow[], hideActors: boolean): string {
  const columns: Column[] = [
    ['EVE time', ({ occurredAt }) => eveTime(occurredAt)],
    ...(hideActors ? [] : ACTOR_COLUMNS),
    ['Source', ({ source }) => source],
    ['Action', ({ verb, noun }) => [verb, noun].filter(Boolean).join(' ')],
    ['Target', ({ targets }) => targets.map(auditTargetText).join('; ')],
    [
      'Changes',
      ({ changes }) =>
        changes
          .map(({ label, from, to }) => `${label}: ${from === null ? '' : `${from} → `}${to}`)
          .join('; '),
    ],
    ['Details', ({ note }) => note ?? ''],
    ['Kind', ({ kind }) => kind],
    ['Event ID', ({ id }) => id],
  ];
  const lines = [
    columns.map(([title]) => title),
    ...rows.map((row) => columns.map(([, cell]) => cell(row))),
  ];
  // Without the mark at the start, Excel does not read the file as UTF-8.
  return `\uFEFF${lines.map((cells) => `${cells.map(toCsvCell).join(',')}\r\n`).join('')}`;
}

function eveTime(iso: string): string {
  const { date, time, ms } = auditClock(iso, 'eve');
  return `${date} ${time}.${ms}`;
}

/**
 * What makes a spreadsheet run a cell as a formula, also in its full-width form, where a cell
 * can begin. One that splits on `;` or tabs ignores the quotes around all but a line's first
 * cell, so a cell can also begin after any `;`, tab or line break inside the text, where quotes
 * may stand before the formula.
 */
const FORMULA_START = /(?<=^\s*|[;\t\r\n][\s"]*)[=+\-@＝＋－＠]/g;

/** Cells hold text that players typed, so what could run is marked as text by a `'`. */
function toCsvCell(text: string): string {
  return `"${text.replace(FORMULA_START, "'$&").replaceAll('"', '""')}"`;
}
