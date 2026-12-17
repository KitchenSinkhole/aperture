import { userApiMutationRoute } from '@/lib/userApi/handler';
import {
  serveUserApiSignatureDelete,
  serveUserApiSignatureUpdate,
} from '@/lib/userApi/signaturesWrite';

/** PATCH / DELETE one signature on the token's map. */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const route = userApiMutationRoute('signatures-item', 'signatures_write', null, {
  patch: serveUserApiSignatureUpdate,
  delete: serveUserApiSignatureDelete,
});

export const PATCH = route.PATCH!;
export const DELETE = route.DELETE!;
export const OPTIONS = route.OPTIONS;