import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const slot = (name: string) => [...document.querySelectorAll(`[data-slot="${name}"]`)];

function settings(open: boolean) {
  return (
    <Dialog open={open}>
      <DialogContent>
        <DialogTitle>Settings</DialogTitle>
      </DialogContent>
    </Dialog>
  );
}

describe('dialog backdrop', () => {
  it('shows one backdrop behind a dialog on its own', async () => {
    await act(async () => root.render(settings(true)));
    expect(slot('dialog-overlay')).toHaveLength(1);
  });

  it('covers the sheet a dialog was opened from', async () => {
    const render = (open: boolean) =>
      act(async () =>
        root.render(
          <Sheet open>
            <SheetContent>
              <SheetTitle>Characters</SheetTitle>
            </SheetContent>
            {settings(open)}
          </Sheet>,
        ),
      );
    await render(false);
    expect(slot('dialog-overlay')).toHaveLength(0);

    await render(true);
    const [backdrop, ...rest] = slot('dialog-overlay');
    expect(rest).toHaveLength(0);
    const [sheet] = slot('sheet-content');
    const [dialog] = slot('dialog-content');
    // Equal z-index, so document order decides what is on top.
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(sheet!.compareDocumentPosition(backdrop!) & FOLLOWING).toBeTruthy();
    expect(backdrop!.compareDocumentPosition(dialog!) & FOLLOWING).toBeTruthy();
  });
});
