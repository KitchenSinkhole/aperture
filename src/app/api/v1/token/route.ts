import { serveUserApiToken, userApiRoute, type UserApiDeleteRouteHandlers } from '@/lib/userApi/handler';
import type { UserApiRouteHandlers } from '@/types';
import { serveUserApiSelfRevoke } from '@/lib/userApi/selfRevoke';

/** GET /api/v1/token. DELETE revokes the presented token. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiRoute('token', null, serveUserApiToken, {
  delete: serveUserApiSelfRevoke,
}) as UserApiRouteHandlers & UserApiDeleteRouteHandlers;

export const GET = route.GET;
export const DELETE = route.DELETE;
export const OPTIONS = route.OPTIONS;
