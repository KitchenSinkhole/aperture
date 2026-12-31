import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignatureSearchModule } from '@/components/sidebar/SignatureSearchModule';
import type { MapConnectionEdge, MapSignature, MapSystemNode, SigSearchFilters } from '@/types';

function makeSystem(id: string, name: string): MapSystemNode {
  return {
    id,
    systemId: 31_000_000 + Number(id),
    name,
    alias: null,
    tag: null,
    intelNotes: null,
    status: 'unknown',
    security: 'C3',
    trueSec: null,
    effect: null,
    regionName: 'A-R00001',
    constellationName: 'A-C00001',
    statics: [],
    staticTypeIds: [],
    tradeHub: null,
    locked: false,
    lockedByCharacterId: null,
    lockedByName: null,
    rallyAt: null,
    positionX: 0,
    positionY: 0,
  };
}

function makeSig(id: string, sigId: string, mapSystemId: string): MapSignature {
  const at = new Date().toISOString();
  return {
    id,
    sigId,
    mapSystemId,
    mapConnectionId: null,
    groupKey: null,
    classKind: null,
    activityOverride: null,
    typeId: null,
    eolStage: 'none',
    wormholeCode: null,
    name: null,
    description: null,
    expiresAt: at,
    createdAt: at,
    updatedAt: at,
  };
}

const FILTERS: SigSearchFilters = {
  name: '',
  groupKey: null,
  maxAgeHours: null,
  securityClasses: [],
  includeAnomalies: true,
  includeSignatures: true,
  activity: null,
  inChain: true,
};

function makeConnection(scope: MapConnectionEdge['scope']): MapConnectionEdge {
  return {
    id: '100',
    source: '1',
    target: '2',
    scope,
    massStatus: 'fresh',
    jumpMassClass: null,
    eolStage: 'none',
    preserveMass: false,
    isRolling: false,
    isStatic: false,
    sourceBubbled: false,
    targetBubbled: false,
    eolAt: null,
    eolSource: null,
    createdAt: new Date().toISOString(),
  };
}

const SYSTEMS = [makeSystem('1', 'J111111'), makeSystem('2', 'J222222')];
const SIGNATURES = [makeSig('10', 'AAA', '1'), makeSig('20', 'BBB', '2')];

type Overrides = {
  homeMapSystemId?: string | null;
  connections?: MapConnectionEdge[];
  filters?: SigSearchFilters;
  onFiltersChange?: (f: SigSearchFilters) => void;
};

function element({
  homeMapSystemId = '1',
  connections = [],
  filters = FILTERS,
  onFiltersChange = () => {},
}: Overrides = {}) {
  return (
    <SignatureSearchModule
      systems={SYSTEMS}
      signatures={SIGNATURES}
      connections={connections}
      homeMapSystemId={homeMapSystemId}
      filters={filters}
      onFiltersChange={onFiltersChange}
      onNavigate={() => {}}
      tagScheme="none"
    />
  );
}

const render = (overrides?: Overrides) => renderToStaticMarkup(element(overrides));

const checkbox = (html: string) => html.match(/<input type="checkbox"[^>]*>/)?.[0];

describe('SignatureSearchModule — Home chain only', () => {
  it('renders the checkbox ticked and hides sigs outside the Home chain', () => {
    const html = render();
    expect(html).toContain('Home chain only');
    expect(checkbox(html)).toContain('checked=""');
    expect(html).toContain('AAA');
    expect(html).not.toContain('BBB');
  });

  it('shows sigs in a system linked to Home by a wormhole', () => {
    expect(render({ connections: [makeConnection('wh')] })).toContain('BBB');
  });

  it('shows every sig when unticked', () => {
    const html = render({ filters: { ...FILTERS, inChain: false } });
    expect(checkbox(html)).not.toContain('checked=""');
    expect(html).toContain('AAA');
    expect(html).toContain('BBB');
  });

  it('omits the checkbox and shows every sig on a map without a Home', () => {
    const html = render({ homeMapSystemId: null });
    expect(html).not.toContain('Home chain only');
    expect(html).toContain('AAA');
    expect(html).toContain('BBB');
  });
});

describe('SignatureSearchModule — Home chain only, mounted', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const mount = (overrides?: Overrides) => act(() => root.render(element(overrides)));

  it('re-filters as connections and the Home change', () => {
    mount();
    expect(container.textContent).not.toContain('BBB');

    mount({ connections: [makeConnection('wh')] });
    expect(container.textContent).toContain('BBB');

    mount({ connections: [makeConnection('stargate')] });
    expect(container.textContent).not.toContain('BBB');

    mount({ homeMapSystemId: '2' });
    expect(container.textContent).toContain('BBB');
    expect(container.textContent).not.toContain('AAA');
  });

  it('commits the unticked state when clicked', () => {
    const onFiltersChange = vi.fn();
    mount({ onFiltersChange });
    act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(onFiltersChange).toHaveBeenCalledWith({ ...FILTERS, inChain: false });
  });
});
