import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SignaturePasteHotkey } from '@/components/map/SignaturePasteHotkey';

const SCAN = 'ABC-123\tCosmic Signature\tGas Site\tBarren Perimeter Reservoir\t100.0%\t4.5 AU';

describe('SignaturePasteHotkey', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(toast, 'info');
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    const ignore = () => {};
    act(() =>
      root.render(
        <SignaturePasteHotkey
          mapId="7"
          selectedSystem={null}
          systems={[]}
          viewerCharacterIds={[]}
          onBulkPaste={ignore}
          lazyDelete={false}
          onLazyDeleteConsume={ignore}
          onLazyDeletePasteResult={ignore}
        />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // With no system selected, a scan that is taken answers with a hint.
  const takes = (inputType: string) => {
    const input = document.createElement('input');
    input.type = inputType;
    container.append(input);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => SCAN } });
    act(() => void input.dispatchEvent(event));
    return vi.mocked(toast.info).mock.calls.length > 0;
  };

  it.each(['range', 'radio'])('takes a scan while a %s input has the focus', (type) => {
    expect(takes(type)).toBe(true);
  });

  it('leaves a paste into a text field alone', () => {
    expect(takes('text')).toBe(false);
  });
});
