import 'server-only';
import { type NextRequest } from 'next/server';
import { getSession } from '@/lib/session';
import {
  gangsOnMap,
  iskDestroyedOnMap,
  latestMapKills,
  recentMapKills,
} from '@/lib/map/recentKills';
import { requireMapView } from '../../utils';
import { withApiMetrics } from '@/lib/metrics/httpInstrumentation';
import type { MapKillRows, MapKillView } from '@/types';

/**
 * GET /api/map/[mapId]/recent-kills: the last hour's kills in the map's systems,
 * with `?view=latest` each system's newest kill of the last six hours, with
 * `?view=value` each system's ISK destroyed over the last 24 hours, or with
 * `?view=gangs` the gangs of the last two hours, less those mostly of the viewer's own side.
 */

export const runtime = 'nodejs';

type Viewed = { mapId: bigint; characterId: bigint };

const READS: {
  [V in MapKillView]: (viewed: Viewed) => Promise<MapKillRows[V][]>;
} = {
  hour: ({ mapId }) => recentMapKills(mapId),
  latest: ({ mapId }) => latestMapKills(mapId),
  value: ({ mapId }) => iskDestroyedOnMap(mapId),
  gangs: ({ mapId, characterId }) => gangsOnMap(mapId, characterId),
};

const isView = (view: string): view is MapKillView => Object.hasOwn(READS, view);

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
    if (!isView(view)) {
      return Response.json({ ok: false, error: 'Unknown view' }, { status: 400 });
    }
    return Response.json({ ok: true, kills: await READS[view](guard) });
  },
);
