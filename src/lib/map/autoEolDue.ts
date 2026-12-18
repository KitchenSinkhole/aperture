import { eq, sql, type SQL } from 'drizzle-orm';
import { apertureConfig } from '../../../aperture.config';
import type { db } from '@/db/client';
import { universeDogmaAttribute } from '@/db/schema';
import { boundWormholeCodeSql } from '@/lib/map/connectionDeathSnapshot';
import type { Tx } from '@/lib/map/mutations/core';

// No `import 'server-only'`: the auto-EOL cron (graphile-worker, bare tsx) shares this.

export const LIFETIME_ATTRIBUTE = 'wormholeMaxStableTime';

/** The dogma attribute id of a wormhole type's catalogued lifetime (minutes), or null when the SDE lacks it. */
export async function readLifetimeAttributeId(executor: typeof db | Tx): Promise<number | null> {
  const [attr] = await executor
    .select({ id: universeDogmaAttribute.id })
    .from(universeDogmaAttribute)
    .where(eq(universeDogmaAttribute.name, LIFETIME_ATTRIBUTE))
    .limit(1);
  return attr?.id ?? null;
}

/**
 * A condition over an `ap_map_connection` row aliased `c`: true once the hole
 * is within `WORMHOLE_EOL_NOMINAL_MS` of its type's catalogued lifetime. The
 * type comes from the bound signatures (`boundWormholeCodeSql`); an untyped
 * static falls back to the source system's single static leading into the
 * target's class. K162-only, untyped non-static and ambiguous-static holes are
 * never due. Says nothing about the row's EOL stage, source, scope or map.
 */
export function autoEolDueSql(lifetimeAttrId: number): SQL<boolean> {
  return sql<boolean>`exists (
    select 1
    from (
      select ${boundWormholeCodeSql(sql`w.name`)} as code,
             min(e.value) filter (where w.name <> 'K162') as minutes
      from ap_map_signature s
      join universe_wormhole w on w.type_id = s.type_id
      left join universe_type_attribute_effective e
        on e.type_id = w.type_id and e.attr_id = ${lifetimeAttrId}
      where s.map_connection_id = c.id
    ) bound
    left join lateral (
      select min(e.value) as minutes
      from ap_map_system src
      join universe_system_static st on st.system_id = src.system_id
      join universe_wormhole w on w.type_id = st.type_id
      join ap_map_system tgt on tgt.id = c.target_map_system_id
      join universe_system tsys on tsys.id = tgt.system_id
      left join universe_type_attribute_effective e
        on e.type_id = w.type_id and e.attr_id = ${lifetimeAttrId}
      where src.id = c.source_map_system_id and w.target_class = tsys.security
      having count(*) = 1
    ) fallback on bound.code is null and c.is_static
    where c.created_at
        + coalesce(case when bound.code <> 'K162' then bound.minutes end, fallback.minutes)
          * interval '1 minute'
        - make_interval(secs => ${apertureConfig.WORMHOLE_EOL_NOMINAL_MS / 1000}::double precision)
      <= now()
  )`;
}
