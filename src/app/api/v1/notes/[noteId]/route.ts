import { userApiMutationRoute } from '@/lib/userApi/handler';
import { serveUserApiNoteDelete, serveUserApiNoteUpdate } from '@/lib/userApi/notesWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('notes-item', 'notes_write', null, {
  patch: serveUserApiNoteUpdate,
  delete: serveUserApiNoteDelete,
});

export const PATCH = route.PATCH!;
export const DELETE = route.DELETE!;
export const OPTIONS = route.OPTIONS;