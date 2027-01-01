import { AuditConsole } from '@/components/audit/AuditConsole';
import { MapNotFound } from '@/components/map/MapEmptyState';
import { requireMapCapability } from '@/lib/auth/rights';
import { loadMapSettings } from '@/lib/map/loadMap';
import { requireSession } from '@/lib/session';

export default async function MapAuditPage({ params }: { params: Promise<{ mapId: string }> }) {
  const session = await requireSession();
  const { mapId: rawMapId } = await params;
  // Up to 18 digits always fit the id column, a Postgres `bigint`.
  if (!/^\d{1,18}$/.test(rawMapId)) return <MapNotFound />;
  const mapId = BigInt(rawMapId);

  const guard = await requireMapCapability(session, mapId, 'audit_view');
  const settings = guard.ok ? await loadMapSettings(guard.characterId, mapId) : null;
  if (!settings) return <MapNotFound />;

  return <AuditConsole mapId={mapId.toString()} mapName={settings.name} />;
}
