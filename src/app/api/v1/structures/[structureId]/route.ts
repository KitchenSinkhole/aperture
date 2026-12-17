import { userApiMutationRoute } from '@/lib/userApi/handler';
import {
  serveUserApiStructureDelete,
  serveUserApiStructureUpdate,
} from '@/lib/userApi/structuresApi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('structures-item', 'structures_write', null, {
  patch: serveUserApiStructureUpdate,
  delete: serveUserApiStructureDelete,
});

export const PATCH = route.PATCH!;
export const DELETE = route.DELETE!;
export const OPTIONS = route.OPTIONS;