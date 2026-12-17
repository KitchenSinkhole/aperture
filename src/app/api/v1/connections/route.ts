import { userApiMutationRoute } from '@/lib/userApi/handler';
import { serveUserApiConnectionCreate } from '@/lib/userApi/connectionsWrite';

/** POST /api/v1/connections — create a connection between two on-map systems. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('connections', 'connections_write', serveUserApiConnectionCreate);

export const POST = route.POST!;
export const OPTIONS = route.OPTIONS;