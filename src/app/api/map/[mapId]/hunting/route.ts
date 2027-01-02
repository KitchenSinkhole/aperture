import 'server-only';
import { getSession } from '@/lib/session';
import { huntingOnMap } from '@/lib/map/hunting';
import { requireMapView } from '../../utils';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';

/** GET /api/map/[mapId]/hunting: how much there is to hunt around the map's k-space systems. */

export const runtime = 'nodejs';

export const GET = withApiMetrics(
  '/api/map/:mapId/hunting',
  async function GET(_request: Request, { params }: { params: Promise<{ mapId: string }> }) {
    const session = await getSession();
    const { mapId: rawMapId } = await params;
    const guard = await requireMapView(rawMapId, session);
    if (!guard.ok) {
      return Response.json({ ok: false, error: guard.error }, { status: guard.status });
    }
    return Response.json({ ok: true, hunting: await huntingOnMap(guard.mapId) });
  },
);
