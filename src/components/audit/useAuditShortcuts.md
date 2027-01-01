## useAuditShortcuts.ts

**Purpose:** Single-key shortcuts of the audit page.
**File:** `src/components/audit/useAuditShortcuts.ts`

---

### useAuditShortcuts(onKey: (key: string) => boolean): void
Calls `onKey` with every key pressed on the page, in lower case, while mounted. `onKey` returns whether it used the key, which then does nothing else.

It is not called:
- while a text field has the focus;
- for `Enter` while a button or link has the focus, which it presses;
- while anything with the role of a dialog, menu or list box is open, so the `Escape` that closes a popup does no more than that;
- for what `auditShortcutKey` leaves out.

---

### auditShortcutKey(event: KeyboardEvent): string | null
The key of a native or React key event in lower case. Null with Ctrl, Alt or Meta held, during input method composition, and for the repeats of a held key other than `j` and `k`.
