import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getBlackoutStatus, isBlackedOut } from '@/lib/auth/blackout';
import { readAuditEvent } from '@/lib/map/auditFeed';
import { isAuditEventId } from '@/lib/map/auditQuery';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import { requireMapCapability } from '../../../../utils';

/**
 * GET /api/map/[mapId]/audit/events/[eventId]
 * One audit event with its stored payload and extras. Read-only, gated by the
 * `audit_view` capability.
 */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/audit/events/:eventId',
  async function GET(
    _request: NextRequest,
    { params }: { params: Promise<{ mapId: string; eventId: string }> },
  ) {
    const session = await getSession();
    const { mapId: rawMapId, eventId } = await params;
    const guard = await requireMapCapability(rawMapId, session, 'audit_view');
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }

    if (!isAuditEventId(eventId)) {
      return Response.json({ ok: false, error: 'Invalid event id.' }, { status: 400 });
    }

    const hideActors = isBlackedOut(await getBlackoutStatus(session!.userId));
    const event = await readAuditEvent({
      mapId: guard.mapId,
      eventId: BigInt(eventId),
      hideActors,
    });
    if (!event) return Response.json({ ok: false, error: 'Event not found.' }, { status: 404 });
    return Response.json({
      ok: true,
      data: { ...event, now: new Date().toISOString(), ...(hideActors && { actorsHidden: true }) },
    });
  },
);
