import {
  serveUserApiStructures,
  serveUserApiStructureCreate,
} from '@/lib/userApi/structuresApi';
import {
  userApiMutationRoute,
  userApiOptionsPreflight,
  userApiRoute,
} from '@/lib/userApi/handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const readRoute = userApiRoute('structures', 'structures', serveUserApiStructures);
const writeRoute = userApiMutationRoute(
  'structures-create',
  'structures_write',
  serveUserApiStructureCreate,
);

export const GET = readRoute.GET;
export const POST = writeRoute.POST!;
export const OPTIONS = userApiOptionsPreflight(
  '/api/v1/structures',
  'GET, POST, OPTIONS',
  'Authorization, If-None-Match, Content-Type',
);