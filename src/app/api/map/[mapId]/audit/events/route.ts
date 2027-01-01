import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getBlackoutStatus, isBlackedOut } from '@/lib/auth/blackout';
import { queryAuditLog, readAuditRequest } from '@/lib/map/auditFeed';
import { parseAuditCursor } from '@/lib/map/auditQuery';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import type { AuditQueryError } from '@/types';
import { requireMapCapability } from '../../../utils';

/**
 * GET /api/map/[mapId]/audit/events
 * One keyset page of the audit log for a view: `q`, `range` or `from` + `to`, and
 * `sort`, as the page URL carries them, plus `cursor`, `after` and `limit`.
 * Read-only, gated by the `audit_view` capability.
 */

export const runtime = 'nodejs';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

export const GET = withApiMetrics(
  '/api/map/:mapId/audit/events',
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

    const position = (name: 'cursor' | 'after') => {
      const raw = sp.get(name);
      const parsed = raw === null ? null : parseAuditCursor(raw);
      if (raw !== null && !parsed) {
        errors.push({ token: `${name}=${raw}`, message: 'Not a position in the log.' });
      }
      return parsed;
    };
    const cursor = position('cursor');
    const after = position('after');

    const rawLimit = sp.get('limit');
    const limit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
    if (rawLimit !== null && !/^[1-9]\d*$/.test(rawLimit)) {
      errors.push({ token: `limit=${rawLimit}`, message: 'Use a whole number from 1.' });
    }

    if (!view.ok || errors.length > 0) {
      const error = errors.map((e) => `${e.token}: ${e.message}`).join(' ');
      return Response.json({ ok: false, error, errors }, { status: 400 });
    }

    const hideActors = isBlackedOut(await getBlackoutStatus(session!.userId));
    const page = await queryAuditLog({
      ...view.request,
      mapId: guard.mapId,
      hideActors,
      cursor,
      after,
      limit: Math.min(limit, MAX_LIMIT),
    });
    return Response.json({
      ok: true,
      data: { ...page, now: now.toISOString(), ...(hideActors && { actorsHidden: true }) },
    });
  },
);
