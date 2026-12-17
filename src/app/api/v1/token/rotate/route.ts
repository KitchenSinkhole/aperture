import { userApiMutationRoute } from '@/lib/userApi/handler';
import { serveUserApiTokenRotate } from '@/lib/userApi/rotate';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('token-rotate', null, (_request, record) =>
  serveUserApiTokenRotate(record),
);

export const POST = route.POST;
export const OPTIONS = route.OPTIONS;