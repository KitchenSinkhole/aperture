import {
  serveUserApiProjection,
  userApiMutationRoute,
  userApiOptionsPreflight,
  userApiRoute,
} from '@/lib/userApi/handler';
import { serveUserApiNoteCreate } from '@/lib/userApi/notesWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const readRoute = userApiRoute('notes', 'notes', serveUserApiProjection('notes'));
const writeRoute = userApiMutationRoute('notes-create', 'notes_write', serveUserApiNoteCreate);

export const GET = readRoute.GET;
export const POST = writeRoute.POST!;
export const OPTIONS = userApiOptionsPreflight(
  '/api/v1/notes',
  'GET, POST, OPTIONS',
  'Authorization, If-None-Match, Content-Type',
);