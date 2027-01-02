import 'server-only';
import { getSession } from '@/lib/session';
import { primeTimeOnMap } from '@/lib/map/primeTime';
import { requireMapView } from '../../utils';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';

/** GET /api/map/[mapId]/prime-time: the usual week of each system on the map. */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/prime-time',
  async function GET(_request: Request, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapView(rawMapId, session);
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }
    return Response.json({
      ok: true,
      systems: await primeTimeOnMap(guard.mapId, guard.characterId),
    });
  },
);
