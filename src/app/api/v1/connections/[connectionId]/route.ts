import { userApiMutationRoute } from '@/lib/userApi/handler';
import {
  serveUserApiConnectionDelete,
  serveUserApiConnectionUpdate,
} from '@/lib/userApi/connectionsWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('connections-item', 'connections_write', null, {
  patch: serveUserApiConnectionUpdate,
  delete: serveUserApiConnectionDelete,
});

export const PATCH = route.PATCH!;
export const DELETE = route.DELETE!;
export const OPTIONS = route.OPTIONS;