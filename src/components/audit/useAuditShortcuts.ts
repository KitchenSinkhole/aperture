'use client';

import { useEffect, useEffectEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';

const TEXT_FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable=false])';

/** What presses itself on Enter while it has the focus. */
const CONTROL = 'button, a[href], [role=button]';

/** Menus and popovers, the time picker and the export menu among them, name their role. */
const OPEN_POPUP = ['dialog', 'alertdialog', 'menu', 'listbox']
  .map((role) => `[role=${role}]:not([data-closed])`)
  .join(', ');

/** Keys that act again and again while they are held down. */
const REPEATING: ReadonlySet<string> = new Set(['j', 'k']);

/** The key pressed, in lower case, or null for a key combination or one meant for typing. */
export function auditShortcutKey(event: KeyboardEvent | ReactKeyboardEvent): string | null {
  const native = 'nativeEvent' in event ? event.nativeEvent : event;
  if (native.ctrlKey || native.metaKey || native.altKey || native.isComposing) return null;
  const key = native.key.toLowerCase();
  return native.repeat && !REPEATING.has(key) ? null : key;
}

/**
 * Calls `onKey` for keys pressed anywhere on the page, except in a text field or while a
 * popup is open. `onKey` says whether it used the key.
 */
export function useAuditShortcuts(onKey: (key: string) => boolean) {
  const handle = useEffectEvent(onKey);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      const key = auditShortcutKey(event);
      if (key === null) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(TEXT_FIELD)) return;
      if (key === 'enter' && target?.closest(CONTROL)) return;
      if (document.querySelector(OPEN_POPUP)) return;
      if (handle(key)) event.preventDefault();
    };
    // Before the popups hear of it: the Escape that closes one must still find it open.
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);
}
