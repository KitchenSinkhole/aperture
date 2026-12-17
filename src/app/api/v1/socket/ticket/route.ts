import { userApiMutationRoute } from '@/lib/userApi/handler';
import { mintUserApiSocketTicket } from '@/lib/userApi/socketTicket';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('socket-ticket', null, (_request, record) =>
  mintUserApiSocketTicket(record),
);

export const POST = route.POST;
export const OPTIONS = route.OPTIONS;