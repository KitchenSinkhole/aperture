import 'server-only';
import type { UserApiMutationOutcome } from '@/types';

/** Maps `mintMapApiTokenInTx` refusal messages to API outcomes (not bearer invalidation). */
export function userApiMintErrorOutcome(message: string): UserApiMutationOutcome | null {
  switch (message) {
    case 'The API is turned off on this map.':
      return { ok: false, status: 403, code: 'api_disabled', error: message };
    case 'This map does not expose every scope you chose.':
      return { ok: false, status: 403, code: 'insufficient_scope', error: message };
    case "Your account's main character cannot use the API on this map.":
      return { ok: false, status: 403, code: 'access_lost', error: message };
    case 'API access is blocked for your account.':
      return { ok: false, status: 403, code: 'account_blocked', error: message };
    case 'Account not found.':
      return {
        ok: false,
        status: 500,
        code: 'server_error',
        error: 'The server failed to build this response. Retry later.',
      };
    default:
      if (
        message.startsWith('You already have ') ||
        message.startsWith('Your account already has ')
      ) {
        return { ok: false, status: 400, code: 'invalid_request', error: message };
      }
      return null;
  }
}