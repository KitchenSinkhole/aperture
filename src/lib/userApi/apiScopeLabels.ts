import type { ApiScope } from '@/types';

export const API_SCOPE_LABEL: Record<ApiScope, string> = {
  map: 'Map',
  signatures: 'Signatures',
  signatures_write: 'Signatures (write)',
  pilots: 'Pilots',
  notes: 'Notes',
  mass_log: 'Mass log',
  kills: 'Kills',
};

export function formatMissingScopeReason(scope: ApiScope): string {
  return `Does not allow: ${API_SCOPE_LABEL[scope] ?? scope}`;
}