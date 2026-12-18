import {
  serveUserApiProjection,
  userApiMutationRoute,
  userApiOptionsPreflight,
  userApiRoute,
} from '@/lib/userApi/handler';
import { serveUserApiSignatureCreate } from '@/lib/userApi/signaturesWrite';

/** GET /api/v1/signatures — read. POST — create one signature (`signatures_write`). */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const readRoute = userApiRoute('signatures', 'signatures', serveUserApiProjection('signatures'));
const writeRoute = userApiMutationRoute(
  'signatures-create',
  'signatures_write',
  serveUserApiSignatureCreate,
);

export const GET = readRoute.GET;
export const POST = writeRoute.POST!;
export const OPTIONS = userApiOptionsPreflight(
  '/api/v1/signatures',
  'GET, POST, OPTIONS',
  'Authorization, If-None-Match, Content-Type',
);