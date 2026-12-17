import { describe, expect, it } from 'vitest';
import { getUserApiDeviceClient, userApiDeviceClients } from '../../aperture.config';
import { validateDeviceClient } from '@/lib/userApi/device';

describe('device client registry', () => {
  it('lists eves-little-copilot with display name and scopes', () => {
    const c = getUserApiDeviceClient('eves-little-copilot');
    expect(c?.displayName).toBe("Eve's Little CoPilot");
    expect(c?.allowedScopes).toContain('signatures_write');
  });

  it('rejects unknown clients and out-of-allowlist scopes', () => {
    expect(validateDeviceClient('unknown-app', ['map']).ok).toBe(false);
    expect(validateDeviceClient('eves-little-copilot', ['map']).ok).toBe(true);
    expect(validateDeviceClient('eves-little-copilot', ['kills', 'not_a_scope' as 'map']).ok).toBe(
      false,
    );
  });

  it('registry keys match ids', () => {
    for (const [key, def] of Object.entries(userApiDeviceClients)) {
      expect(def.id).toBe(key);
    }
  });
});