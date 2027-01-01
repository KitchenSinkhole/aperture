import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getBlackoutStatus, isBlackedOut } from '@/lib/auth/blackout';
import { readAuditRequest } from '@/lib/map/auditFeed';
import { summarizeAudit } from '@/lib/map/auditSummary';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import { requireMapCapability } from '../../../utils';

/**
 * GET /api/map/[mapId]/audit/summary
 * Histogram and facet counts for a view: `q` and `range` or `from` + `to`, as the page
 * URL carries them. Read-only, gated by the `audit_view` capability.
 */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/audit/summary',
  async function GET(request: NextRequest, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapCapability(rawMapId, session, 'audit_view');
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }

    const now = new Date();
    const view = readAuditRequest(request.nextUrl.searchParams, now);
    if (!view.ok) {
      const error = view.errors.map((e) => `${e.token}: ${e.message}`).join(' ');
      return Response.json({ ok: false, error, errors: view.errors }, { status: 400 });
    }

    const { query, from, to } = view.request;
    const hideActors = isBlackedOut(await getBlackoutStatus(session!.userId));
    const summary = await summarizeAudit({ mapId: guard.mapId, query, from, to, hideActors }, now);
    return Response.json({
      ok: true,
      data: { ...summary, now: now.toISOString(), ...(hideActors && { actorsHidden: true }) },
    });
  },
);
