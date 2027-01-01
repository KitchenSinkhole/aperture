import type React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('next/navigation', () => ({ useParams: () => ({ slug: ['42'] }) }));
vi.mock('@/app/(app)/actions/character', () => ({
  addCharacterAction: vi.fn(),
  getAccountTrackingAction: vi.fn(),
  getMapTrackingAction: vi.fn(),
  setAutoTrackNewMapsAction: vi.fn(),
  setCharacterTrackingAction: vi.fn(),
  signOutAction: vi.fn(),
}));
vi.mock('@/components/chrome/StopTrackingDialog', () => ({ StopTrackingDialog: () => null }));
vi.mock('@/components/account/AccountSettingsDialog', () => ({ AccountSettingsDialog: () => null }));
// Base UI primitives need portals and contexts jsdom can't provide: the stubs
// render inline, the Sheet's content renders only while open, and the menu's
// checkbox item is a plain button carrying `aria-checked`.
vi.mock('@/components/ui/sheet', async () => {
  const { createContext, createElement, useContext } = await import('react');
  const State = createContext<{ open: boolean; onOpenChange?: (open: boolean) => void }>({
    open: false,
  });
  const passthrough = ({ children }: { children?: React.ReactNode }) =>
    createElement('div', null, children);
  return {
    Sheet: ({
      children,
      open,
      onOpenChange,
    }: {
      children?: React.ReactNode;
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
    }) => createElement(State.Provider, { value: { open: !!open, onOpenChange } }, children),
    SheetTrigger: function SheetTrigger() {
      const { onOpenChange } = useContext(State);
      return createElement(
        'button',
        { type: 'button', 'data-slot': 'sheet-trigger', onClick: () => onOpenChange?.(true) },
        'Open',
      );
    },
    SheetContent: function SheetContent({ children }: { children?: React.ReactNode }) {
      const { open } = useContext(State);
      return open ? createElement('div', null, children) : null;
    },
    SheetDescription: passthrough,
    SheetHeader: passthrough,
    SheetTitle: passthrough,
  };
});
vi.mock('@/components/ui/menu', async () => {
  const { createElement } = await import('react');
  const passthrough = ({ children }: { children?: React.ReactNode }) =>
    createElement('div', null, children);
  return {
    Menu: passthrough,
    MenuContent: passthrough,
    MenuTrigger: () => null,
    MenuSeparator: () => createElement('hr'),
    MenuItem: ({
      children,
      disabled,
      onClick,
    }: {
      children?: React.ReactNode;
      disabled?: boolean;
      onClick?: () => void;
    }) => createElement('button', { type: 'button', disabled, onClick }, children),
    MenuCheckboxItem: ({
      children,
      checked,
      disabled,
      onCheckedChange,
    }: {
      children?: React.ReactNode;
      checked?: boolean;
      disabled?: boolean;
      onCheckedChange?: (next: boolean) => void;
    }) =>
      createElement(
        'button',
        {
          type: 'button',
          role: 'menuitemcheckbox',
          'aria-checked': checked ? 'true' : 'false',
          disabled,
          onClick: () => onCheckedChange?.(!checked),
        },
        children,
      ),
  };
});
vi.mock('@/components/ui/avatar', async () => {
  const { createElement } = await import('react');
  return {
    Avatar: ({ children }: { children?: React.ReactNode }) => createElement('span', null, children),
    AvatarImage: () => null,
    AvatarFallback: () => null,
  };
});
vi.mock('@/components/ui/button', async () => {
  const { createElement } = await import('react');
  return {
    Button: ({
      children,
      disabled,
      onClick,
      type,
    }: {
      children?: React.ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      type?: 'button' | 'submit';
    }) => createElement('button', { type: type ?? 'button', disabled, onClick }, children),
  };
});

import { toast } from 'sonner';
import {
  getAccountTrackingAction,
  getMapTrackingAction,
  setAutoTrackNewMapsAction,
  setCharacterTrackingAction,
} from '@/app/(app)/actions/character';
import { CharacterPanel } from '@/components/chrome/CharacterPanel';

// ---------------------------------------------------------------------------
// Serialized fake server: Next.js runs Server Actions one at a time, so each
// mocked call queues and is answered in dispatch order against `server`.
// ---------------------------------------------------------------------------

const CHAR = '9001';
const queue: (() => void)[] = [];
const server = { autoTrackNewMaps: true, writeOk: true };

function enqueue<T>(run: () => T): Promise<T> {
  return new Promise((resolve) => queue.push(() => resolve(run())));
}

async function flushOne(): Promise<void> {
  await act(async () => {
    queue.shift()?.();
  });
}

async function flushAll(): Promise<void> {
  while (queue.length > 0) await flushOne();
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  queue.length = 0;
  server.autoTrackNewMaps = true;
  server.writeOk = true;
  vi.mocked(toast.error).mockClear();
  vi.mocked(getAccountTrackingAction).mockImplementation(() =>
    enqueue(() => [
      {
        characterId: CHAR,
        autoTrackNewMaps: server.autoTrackNewMaps,
        maps: [],
        otherMapCount: 0,
      },
    ]),
  );
  vi.mocked(getMapTrackingAction).mockImplementation(() =>
    enqueue(() => ({ mapName: 'Home', trackedIds: [] })),
  );
  vi.mocked(setCharacterTrackingAction).mockImplementation(() =>
    enqueue(() => ({ ok: true as const })),
  );
  vi.mocked(setAutoTrackNewMapsAction).mockImplementation((_id, enabled) =>
    enqueue(() => {
      if (!server.writeOk) return { ok: false as const, error: 'nope' };
      server.autoTrackNewMaps = enabled;
      return { ok: true as const };
    }),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function renderOpenPanel(): Promise<void> {
  act(() => {
    root.render(
      <CharacterPanel
        active={{ id: CHAR, name: 'Pilot' }}
        characters={[{ id: CHAR, name: 'Pilot', status: 'active', authzLevel: 'member' }]}
        mainCharacterId={CHAR}
        travelAnimation={false}
        routeAllowZarzakh={false}
        signatureIndicators={{} as never}
        soundPrefs={{} as never}
      />,
    );
  });
  act(() => {
    container.querySelector<HTMLButtonElement>('[data-slot="sheet-trigger"]')!.click();
  });
  await flushAll();
}

function autoTrackItem(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"]')!;
}

function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

describe('CharacterPanel "Track on new maps"', () => {
  it('settles on the written value when an account read was already in flight', async () => {
    await renderOpenPanel();
    expect(autoTrackItem().getAttribute('aria-checked')).toBe('true');

    // A per-map toggle succeeds and queues an account re-read...
    click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await flushOne();
    // ...and the setting is toggled while that read is still queued ahead of the write.
    click(autoTrackItem());
    await flushAll();

    expect(server.autoTrackNewMaps).toBe(false);
    expect(autoTrackItem().getAttribute('aria-checked')).toBe('false');
  });

  it('shows the server value after two quick toggles that both fail', async () => {
    server.autoTrackNewMaps = false;
    await renderOpenPanel();
    expect(autoTrackItem().getAttribute('aria-checked')).toBe('false');

    server.writeOk = false;
    click(autoTrackItem());
    click(autoTrackItem());
    await flushAll();

    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(autoTrackItem().getAttribute('aria-checked')).toBe('false');
  });
});
