import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getBlackoutStatus, isBlackedOut } from '@/lib/auth/blackout';
import { readSuggestRequest, suggestAuditValues } from '@/lib/map/auditSummary';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import { requireMapCapability } from '../../../utils';

/**
 * GET /api/map/[mapId]/audit/suggest
 * Values for the filter being typed: its `key`, the text so far as `q`, and the range
 * as the page URL carries it. Read-only, gated by the `audit_view` capability.
 */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/audit/suggest',
  async function GET(request: NextRequest, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapCapability(rawMapId, session, 'audit_view');
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }

    const asked = readSuggestRequest(request.nextUrl.searchParams, new Date());
    if (!asked.ok) {
      const error = asked.errors.map((e) => `${e.token}: ${e.message}`).join(' ');
      return Response.json({ ok: false, error, errors: asked.errors }, { status: 400 });
    }

    const hideActors = isBlackedOut(await getBlackoutStatus(session!.userId));
    const suggestions = await suggestAuditValues({
      ...asked.request,
      mapId: guard.mapId,
      hideActors,
    });
    return Response.json({ ok: true, data: suggestions });
  },
);
