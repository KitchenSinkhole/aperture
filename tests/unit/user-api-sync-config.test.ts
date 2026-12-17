import { describe, expect, it } from 'vitest';
import { apertureConfig } from '../../aperture.config';
import {
  resolveUserApiSyncConfig,
  sanitiseUserApiSyncOverrides,
  userApiSyncChanged,
} from '@/lib/userApi/syncConfig';

describe('user API sync config', () => {
  it('fills defaults when api_sync is null', () => {
    const cfg = resolveUserApiSyncConfig(null);
    expect(cfg.map).toEqual(apertureConfig.USER_API_SYNC_DEFAULTS.map);
    expect(cfg.massLog).toEqual({ mode: 'on_demand' });
  });

  it('clamps stored intervals to bounds', () => {
    const cfg = resolveUserApiSyncConfig({ pilots: { intervalSec: 1 } });
    expect(cfg.pilots).toEqual({
      intervalSec: apertureConfig.USER_API_SYNC_BOUNDS.pilots.minSec,
    });
  });

  it('detects effective changes', () => {
    expect(userApiSyncChanged(null, { map: { intervalSec: 45 } })).toBe(true);
    expect(userApiSyncChanged({ map: { intervalSec: 30 } }, null)).toBe(false);
    expect(sanitiseUserApiSyncOverrides({ map: { intervalSec: 45 } })?.map).toEqual({
      intervalSec: 45,
    });
  });
});