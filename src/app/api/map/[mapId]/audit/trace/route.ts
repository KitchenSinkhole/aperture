import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getBlackoutStatus, isBlackedOut } from '@/lib/auth/blackout';
import { readAuditTraceRequest, traceAuditSubject } from '@/lib/map/auditTrace';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import { requireMapCapability } from '../../../utils';

/**
 * GET /api/map/[mapId]/audit/trace
 * The lifespan of one system, connection, signature or note, named by `type` and `id`.
 * Read-only, gated by the `audit_view` capability.
 */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/audit/trace',
  async function GET(request: NextRequest, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapCapability(rawMapId, session, 'audit_view');
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }

    const asked = readAuditTraceRequest(request.nextUrl.searchParams);
    if (!asked.ok) {
      const error = asked.errors.map((e) => `${e.token}: ${e.message}`).join(' ');
      return Response.json({ ok: false, error, errors: asked.errors }, { status: 400 });
    }

    const now = new Date();
    const hideActors = isBlackedOut(await getBlackoutStatus(session!.userId));
    const trace = await traceAuditSubject(
      { ...asked.request, mapId: guard.mapId, hideActors },
      now,
    );
    if (!trace) return Response.json({ ok: false, error: 'Nothing to trace.' }, { status: 404 });
    return Response.json({
      ok: true,
      data: { ...trace, now: now.toISOString(), ...(hideActors && { actorsHidden: true }) },
    });
  },
);
