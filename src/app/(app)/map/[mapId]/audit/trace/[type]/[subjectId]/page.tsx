import { AuditTrace } from '@/components/audit/AuditTrace';
import { MapEmptyState, MapNotFound } from '@/components/map/MapEmptyState';
import { requireMapCapability } from '@/lib/auth/rights';
import { readAuditTraceRequest } from '@/lib/map/auditTrace';
import { loadMapSettings } from '@/lib/map/loadMap';
import { requireSession } from '@/lib/session';

export default async function MapAuditTracePage({
  params,
}: {
  params: Promise<{ mapId: string; type: string; subjectId: string }>;
}) {
  const session = await requireSession();
  const { mapId: rawMapId, type, subjectId } = await params;
  // Up to 18 digits always fit the id column, a Postgres `bigint`.
  if (!/^\d{1,18}$/.test(rawMapId)) return <MapNotFound />;
  const mapId = BigInt(rawMapId);

  const guard = await requireMapCapability(session, mapId, 'audit_view');
  const settings = guard.ok ? await loadMapSettings(guard.characterId, mapId) : null;
  if (!settings) return <MapNotFound />;

  const asked = readAuditTraceRequest(new URLSearchParams({ type, id: subjectId }));
  if (!asked.ok) {
    return (
      <MapEmptyState
        title="Nothing to trace"
        description="This address names no system, connection, signature or note."
      />
    );
  }
  return (
    <AuditTrace
      mapId={mapId.toString()}
      mapName={settings.name}
      type={asked.request.type}
      subjectId={asked.request.id.toString()}
    />
  );
}
