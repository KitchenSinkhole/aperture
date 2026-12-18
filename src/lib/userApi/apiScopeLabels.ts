import type { ApiScope } from '@/types';

export const API_SCOPE_LABEL: Record<ApiScope, string> = {
  map: 'Map',
  signatures: 'Signatures',
  signatures_write: 'Signatures (write)',
  connections_write: 'Connections (write)',
  systems_write: 'Systems (write)',
  pilots: 'Pilots',
  notes: 'Notes',
  notes_write: 'Notes (write)',
  mass_log: 'Mass log',
  kills: 'Kills',
  structures: 'Structures',
  structures_write: 'Structures (write)',
};

/** Plain-language lines for the device approval page and API settings. */
export const API_SCOPE_DESCRIPTION: Record<ApiScope, string> = {
  map: 'Systems on the map and connections between them.',
  signatures: 'Signatures in every system on the map.',
  signatures_write: 'Add, edit, delete signatures, and upload probe-scanner pastes.',
  connections_write: 'Add, edit, and remove connections between systems.',
  systems_write: 'Add systems, edit their intel, and remove them from the map.',
  pilots: 'Online tracked pilots, their systems, and ship types.',
  notes: 'Map notes and per-system intel notes.',
  notes_write: 'Create, edit, and delete map notes.',
  mass_log: 'Logged jumps through connections, including pilot and ship.',
  kills: 'Recent kills in systems on the map.',
  structures: 'Structure intel for systems on the map.',
  structures_write: 'Add, edit, and delete structure intel rows.',
};

export function formatMissingScopeReason(scope: ApiScope): string {
  return `Does not allow: ${API_SCOPE_LABEL[scope] ?? scope}`;
}