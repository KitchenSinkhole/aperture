import { userApiMutationRoute } from '@/lib/userApi/handler';
import { serveUserApiWaypoint } from '@/lib/userApi/waypoint';

/** POST /api/v1/character/waypoint — base link; sets the main character's destination. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('character-waypoint', null, serveUserApiWaypoint);

export const POST = route.POST!;
export const OPTIONS = route.OPTIONS;