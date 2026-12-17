import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// Must be called before the imports that depend on them — Vitest hoists vi.mock calls.
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/lib/sounds/prefsSync', () => ({
  announceSoundPrefs: vi.fn(),
  subscribeSoundPrefs: () => () => {},
}));
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
let zarzakhListener: ((enabled: boolean) => void) | null = null;
vi.mock('@/lib/map/routeZarzakhSync', () => ({
  announceRouteAllowZarzakh: vi.fn(),
  subscribeRouteAllowZarzakh: (listener: (enabled: boolean) => void) => {
    zarzakhListener = listener;
    return () => {
      zarzakhListener = null;
    };
  },
}));
vi.mock('@/app/(app)/actions/account', () => ({
  setConnectionTravelAnimationAction: vi.fn(async () => ({ ok: true })),
  setMainCharacterAction: vi.fn(async () => ({ ok: true })),
  setRouteAllowZarzakhAction: vi.fn(async () => ({ ok: true })),
  setSignatureIndicatorPrefsAction: vi.fn(async () => ({ ok: true })),
  setSoundPrefsAction: vi.fn(async () => ({ ok: true })),
  deleteAccountAction: vi.fn(async () => ({ ok: true })),
}));
// The API tokens section loads through its own Server Actions; covered by account-api-tokens.
vi.mock('@/components/account/AccountApiTokens', () => ({ AccountApiTokens: () => null }));
// A real engine on a silent backend, so the dialog reads and writes the same
// prefs store the map's cue surfaces read.
let engine!: SoundEngine;
vi.mock('@/lib/sounds/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/sounds/engine')>();
  return {
    ...actual,
    getSoundEngine: () => engine,
    useSoundPrefs: () => useSyncExternalStore(engine.subscribe, engine.getPrefs, engine.getPrefs),
  };
});
// Stub the Base UI-backed primitives — they need portals/contexts jsdom can't provide.
vi.mock('@/components/ui/dialog', async () => {
  const { createElement } = await import('react');
  const passthrough =
    (slot: string) =>
    ({ children, className }: { children?: React.ReactNode; className?: string }) =>
      createElement('div', { 'data-slot': slot, className }, children);
  return {
    Dialog: ({ children, open }: { children?: React.ReactNode; open?: boolean }) =>
      open ? createElement('div', { 'data-slot': 'dialog' }, children) : null,
    DialogContent: passthrough('dialog-content'),
    DialogDescription: passthrough('dialog-description'),
    DialogHeader: passthrough('dialog-header'),
    DialogTitle: passthrough('dialog-title'),
  };
});
vi.mock('@/components/ui/avatar', async () => {
  const { createElement } = await import('react');
  const stub = ({ children }: { children?: React.ReactNode }) =>
    createElement('span', null, children);
  return { Avatar: stub, AvatarFallback: stub, AvatarImage: () => null };
});
vi.mock('@/components/ui/button', async () => {
  const { createElement } = await import('react');
  return {
    Button: ({
      children,
      disabled,
      onClick,
      'aria-label': ariaLabel,
    }: {
      children?: React.ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      'aria-label'?: string;
    }) =>
      createElement('button', { type: 'button', disabled, onClick, 'aria-label': ariaLabel }, children),
  };
});
vi.mock('@/components/account/SoundPicker', () => ({ SoundPicker: () => null }));
vi.mock('@/components/account/DeleteAccountDialog', () => ({ DeleteAccountDialog: () => null }));

import { setRouteAllowZarzakhAction, setSoundPrefsAction } from '@/app/(app)/actions/account';
import { announceRouteAllowZarzakh } from '@/lib/map/routeZarzakhSync';
import { AccountSettingsDialog } from '@/components/account/AccountSettingsDialog';
import { createSoundEngine, type SoundEngine } from '@/lib/sounds/engine';
import { DEFAULT_SOUND_PREFS } from '@/lib/sounds/prefs';
import type { SoundPrefs } from '@/types';

const mockSetSoundPrefs = vi.mocked(setSoundPrefsAction);

const soundPrefs: SoundPrefs = {
  ...DEFAULT_SOUND_PREFS,
  enabled: true,
  volume: 0.7,
  events: {
    ...DEFAULT_SOUND_PREFS.events,
    pilotArrived: { ...DEFAULT_SOUND_PREFS.events.pilotArrived, enabled: false },
  },
};

let container: HTMLDivElement;
let root: Root;

function dialog(prefs: SoundPrefs) {
  return (
    <AccountSettingsDialog
      open
      onOpenChange={() => {}}
      characters={[{ id: '1', name: 'Pilot', status: 'active', authzLevel: 'member' }]}
      mainCharacterId="1"
      activeCharacter={{ id: '1', name: 'Pilot' }}
      travelAnimation={false}
      routeAllowZarzakh={false}
      signatureIndicators={{
        globalThresholdMinutes: 180,
        userThresholdMinutes: null,
        showStale: true,
        showUnscanned: true,
      }}
      soundPrefs={prefs}
    />
  );
}

async function render(prefs: SoundPrefs = soundPrefs) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(dialog(prefs));
  });
}

async function rerender(prefs: SoundPrefs) {
  await act(async () => {
    root.render(dialog(prefs));
  });
}

function volumeSlider(): HTMLInputElement {
  const el = container.querySelector<HTMLInputElement>('input[aria-label="Sound volume"]');
  if (!el) throw new Error('volume slider not rendered');
  return el;
}

function eventCheckbox(label: string): HTMLInputElement {
  const el = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!el) throw new Error(`checkbox ${label} not rendered`);
  return el;
}

/** Drive the range input the way a browser does for a keyboard nudge. */
function setSliderValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mockSetSoundPrefs.mockReset();
  mockSetSoundPrefs.mockResolvedValue({ ok: true });
  engine = createSoundEngine({
    backend: {
      isUnlocked: () => false,
      unlock: async () => false,
      onStateChange: () => () => {},
      has: () => true,
      load: async () => true,
      play: () => {},
    },
    election: null,
    bindGestures: false,
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  engine.dispose();
});

describe('AccountSettingsDialog — routing through Zarzakh', () => {
  const zarzakhCheckbox = () => eventCheckbox('Allow routing through Zarzakh');

  beforeEach(() => {
    refresh.mockReset();
    vi.mocked(announceRouteAllowZarzakh).mockReset();
    vi.mocked(setRouteAllowZarzakhAction).mockReset();
    vi.mocked(setRouteAllowZarzakhAction).mockResolvedValue({ ok: true });
  });

  it('is off by default', async () => {
    await render();
    expect(zarzakhCheckbox().checked).toBe(false);
  });

  it("announces a saved change to the device's other tabs", async () => {
    await render();
    await act(async () => zarzakhCheckbox().click());

    expect(setRouteAllowZarzakhAction).toHaveBeenCalledWith(true);
    expect(announceRouteAllowZarzakh).toHaveBeenCalledWith(true);
    expect(zarzakhCheckbox().checked).toBe(true);
  });

  it('rolls back and announces nothing when the save fails', async () => {
    vi.mocked(setRouteAllowZarzakhAction).mockResolvedValue({ ok: false, error: 'nope' });
    await render();
    await act(async () => zarzakhCheckbox().click());

    expect(announceRouteAllowZarzakh).not.toHaveBeenCalled();
    expect(zarzakhCheckbox().checked).toBe(false);
  });

  it("follows another tab's save and refreshes so the Routes panel re-plans", async () => {
    await render();
    await act(async () => zarzakhListener?.(true));

    expect(zarzakhCheckbox().checked).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('AccountSettingsDialog — sound volume', () => {
  it('commits a keyboard-only volume change without waiting for blur', async () => {
    await render();
    const slider = volumeSlider();

    await act(async () => {
      setSliderValue(slider, '40');
      slider.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'ArrowLeft' }));
    });

    expect(mockSetSoundPrefs).toHaveBeenCalledTimes(1);
    expect(mockSetSoundPrefs).toHaveBeenCalledWith(expect.objectContaining({ volume: 0.4 }));
  });

  it('does not re-commit on key release when the volume is unchanged', async () => {
    await render();
    await act(async () => {
      volumeSlider().dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Tab' }));
    });
    expect(mockSetSoundPrefs).not.toHaveBeenCalled();
  });

  it('locks the slider while another control is committing, so commits cannot overlap', async () => {
    await render();
    // A commit that never settles keeps the transition pending.
    mockSetSoundPrefs.mockReturnValue(new Promise(() => {}));

    await act(async () => {
      eventCheckbox('Pilot arrives').click();
    });

    expect(mockSetSoundPrefs).toHaveBeenCalledTimes(1);
    expect(volumeSlider().disabled).toBe(true);
  });
});

describe('AccountSettingsDialog — sound prefs source', () => {
  it('seeds the engine from the saved prefs', async () => {
    await render();
    expect(engine.getPrefs()).toEqual(soundPrefs);
  });

  it('adopts a changed server copy, as after a save on another device', async () => {
    await render();
    const saved: SoundPrefs = {
      ...soundPrefs,
      volume: 0.3,
      events: {
        ...soundPrefs.events,
        killInSystem: { ...soundPrefs.events.killInSystem, enabled: true },
      },
    };

    await rerender(saved);

    expect(engine.getPrefs()).toEqual(saved);
    expect(volumeSlider().value).toBe('30');
    expect(eventCheckbox('Kill on the map').checked).toBe(true);
  });

  it('keeps an uncommitted edit when the server copy re-renders unchanged', async () => {
    await render();
    await act(async () => setSliderValue(volumeSlider(), '40'));

    await rerender({ ...soundPrefs });

    expect(engine.getPrefs().volume).toBe(0.4);
  });
});

describe('AccountSettingsDialog — muted systems', () => {
  function chip(label: string): HTMLButtonElement {
    const el = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!el) throw new Error(`chip ${label} not rendered`);
    return el;
  }

  it('shows the Home pilots mute pressed by default and saves a Home toggle', async () => {
    await render();
    expect(chip('Mute Pilots in Home system').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Mute Kills in Home system').getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      chip('Mute Kills in Home system').click();
    });

    expect(mockSetSoundPrefs).toHaveBeenCalledWith(
      expect.objectContaining({ homeMutes: { kills: true, pilots: true, alerts: false } }),
    );
  });

  it('lists a muted system and drops it on remove', async () => {
    await render({
      ...soundPrefs,
      systemMutes: [{ systemId: 30000142, name: 'Jita', kills: true, pilots: false, alerts: false }],
    });
    expect(chip('Mute Kills in Jita').getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      chip('Stop muting Jita').click();
    });

    expect(mockSetSoundPrefs).toHaveBeenCalledWith(expect.objectContaining({ systemMutes: [] }));
  });
});
