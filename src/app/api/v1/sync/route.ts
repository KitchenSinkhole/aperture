import { serveUserApiSync } from '@/lib/userApi/serveSync';
import { userApiRoute } from '@/lib/userApi/handler';

const resource = userApiRoute('sync', null, serveUserApiSync);

export const GET = resource.GET;
export const OPTIONS = resource.OPTIONS;
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';