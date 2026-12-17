import { userApiMutationRoute } from '@/lib/userApi/handler';
import { serveUserApiSystemCreate } from '@/lib/userApi/systemsWrite';

/** POST /api/v1/systems — add a solar system by EVE `systemId`. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('systems', 'systems_write', serveUserApiSystemCreate);

export const POST = route.POST!;
export const OPTIONS = route.OPTIONS;