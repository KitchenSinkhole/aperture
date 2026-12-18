import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import { getSystemNeighbourhood } from '@/lib/map/systemSearch';
import { requireMapView } from '../../utils';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';

/**
 * GET /api/map/[mapId]/system-neighbourhood?id=<systemId>
 * A solar system's search row plus its stargate neighbours, feeding the add
 * system dialog's current-location suggestion. Returns
 * `{ ok, data: SystemNeighbourhood | null }`.
 *
 * Access: view-only, like system-search.
 */

export const runtime = 'nodejs';

const MAX_INT32 = 2_147_483_647;

export const GET = withApiMetrics('/api/map/:mapId/system-neighbourhood', async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ mapId: string }> },
) {
  const session = await getSession();
  const { mapId: rawMapId } = await params;
  const guard = await requireMapView(rawMapId, session);
  if (!guard.ok) {
    return Response.json({ ok: false, error: guard.error }, { status: guard.status });
  }

  const rawId = request.nextUrl.searchParams.get('id') ?? '';
  const systemId = Number(rawId);
  if (!/^\d{1,10}$/.test(rawId) || systemId > MAX_INT32) {
    return Response.json({ ok: false, error: 'Invalid system id.' }, { status: 400 });
  }
  // An id the SDE doesn't know yet resolves to null rather than an error: the
  // caller looks up wherever the pilot is, unprompted, and must stay quiet.
  const data = await getSystemNeighbourhood(systemId);
  return Response.json({ ok: true, data });
});
