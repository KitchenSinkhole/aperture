import { userApiMutationRoute } from '@/lib/userApi/handler';
import { serveUserApiSystemDelete, serveUserApiSystemUpdate } from '@/lib/userApi/systemsWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('systems-item', 'systems_write', null, {
  patch: serveUserApiSystemUpdate,
  delete: serveUserApiSystemDelete,
});

export const PATCH = route.PATCH!;
export const DELETE = route.DELETE!;
export const OPTIONS = route.OPTIONS;