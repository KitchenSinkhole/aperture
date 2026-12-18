import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { latestMapKills, recentMapKills } from '@/lib/map/recentKills';
import { requireMapView } from '../../utils';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';

/**
 * GET /api/map/[mapId]/recent-kills: the last hour's kills in the map's systems,
 * or with `?view=latest` each system's newest kill of the last six hours.
 */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/recent-kills',
  async function GET(request: NextRequest, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapView(rawMapId, session);
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }
    const view = request.nextUrl.searchParams.get('view') ?? 'hour';
    if (view !== 'hour' && view !== 'latest') {
      return Response.json({ ok: false, error: 'Unknown view' }, { status: 400 });
    }
    const read = view === 'latest' ? latestMapKills : recentMapKills;
    return Response.json({ ok: true, kills: await read(guard.mapId) });
  },
);
