import { MapCanvas } from '@/components/map/MapCanvas';
import { MapEmptyState, MapNotFound } from '@/components/map/MapEmptyState';
import { CurrentMapScopeSync } from '@/components/map/CurrentMapScopeSync';
import { loadMapForView, loadMapSettings } from '@/lib/map/loadMap';
import { loadLiveShareBadges } from '@/lib/map/share';
import { canManageMap, resolveMapCapabilities } from '@/lib/auth/rights';
import { loadRouteConfig } from '@/lib/map/routeConfig';
import { statsForSystems } from '@/lib/map/stats';
import { intelForSystems } from '@/lib/map/intel';
import { structuresForSystems } from '@/lib/structures/read';
import { requireIntelTenant } from '@/lib/structures/guard';
import {
  getAccountCharacters,
  getConnectionTravelAnimation,
  getMainCharacterId,
  getMapLayout,
  getSignatureIndicatorPrefs,
  requireSession,
} from '@/lib/session';

function parseMapId(slug?: string[]): bigint | null {
  const raw = slug?.[0];
  if (!raw || !/^\d+$/.test(raw)) return null;
  try {
    return BigInt(raw);
  } catch {
    return null;
  }
}

export default async function MapPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const session = await requireSession();
  const { slug } = await params;
  const mapId = parseMapId(slug);

  if (mapId === null) {
    return (
      <MapEmptyState
        title="No map selected"
        description="Pick a map from your maps list to view its chain."
      />
    );
  }

  const data = await loadMapForView(mapId, BigInt(session.characterId), session.userId);
  if (!data) {
    return <MapNotFound />;
  }

  const systemIds = data.systems.map((s) => s.systemId);
  const [
    stats,
    intel,
    structures,
    settings,
    travelAnimation,
    signatureIndicators,
    accountCharacters,
    mapLayout,
    routeConfig,
    mainCharacterId,
    canManage,
    capabilities,
    liveShares,
    intelTenant,
  ] = await Promise.all([
    statsForSystems(systemIds),
    intelForSystems(systemIds),
    structuresForSystems(mapId, systemIds, BigInt(session.characterId)),
    loadMapSettings(BigInt(session.characterId), mapId),
    getConnectionTravelAnimation(session.userId),
    getSignatureIndicatorPrefs(session.userId),
    getAccountCharacters(session.userId),
    getMapLayout(session.userId),
    loadRouteConfig(session.userId),
    getMainCharacterId(session.userId),
    canManageMap(BigInt(session.characterId), mapId),
    resolveMapCapabilities(BigInt(session.characterId), mapId),
    loadLiveShareBadges(mapId),
    requireIntelTenant(mapId, BigInt(session.characterId)),
  ]);

  // Active characters drive both the CTRL+V paste location check (ids) and the
  // route planner's source-character picker (id + name).
  const activeCharacters = accountCharacters.filter((c) => c.status === 'active');
  const viewerCharacterIds = activeCharacters.map((c) => Number(c.id));
  const viewerCharacters = activeCharacters.map((c) => ({ id: Number(c.id), name: c.name }));

  // Non-null because `loadMapForView` already succeeded for the same viewer/map.
  if (!settings) {
    return <MapNotFound />;
  }

  return (
    <>
      <CurrentMapScopeSync scope={data.map.type} />
      <MapCanvas
        data={data}
        stats={stats}
        intel={intel}
        structures={structures}
        structureIntelEnabled={intelTenant.ok}
        settings={settings}
        canManage={canManage}
        capabilities={[...capabilities]}
        liveShares={liveShares}
        travelAnimation={travelAnimation}
        signatureIndicators={signatureIndicators}
        viewerCharacterIds={viewerCharacterIds}
        viewerCharacters={viewerCharacters}
        mainCharacterId={mainCharacterId == null ? null : Number(mainCharacterId)}
        viewerUserId={session.userId}
        routePrefs={routeConfig.prefs}
        routeAllowZarzakh={routeConfig.allowZarzakh}
        routeDestinations={routeConfig.destinations}
        mapLayout={mapLayout}
      />
    </>
  );
}
