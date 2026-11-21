import { regionExposure, unitTotal } from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { cleanUnits, type KingdomRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';

export async function warnExposure(tx: Queryable, kingdom: KingdomRow, regionId: string, captured = false) {
  const [region] = await tx.query<{ name: string; troops: Record<string, number> | null }>(
    `select r.name, a.units as troops from regions r left join armies a
        on a.region_id = r.id and a.kingdom_id = $2 and a.status = 'stationed'
     where r.id = $1 and r.owner_kingdom_id = $2`,
    [regionId, kingdom.id],
  );
  if (!region) return;
  const neighbors = await tx.query<{ ownerKingdomId: string | null }>(
    `select r.owner_kingdom_id as "ownerKingdomId" from region_adjacency e
     join regions r on r.id = case when e.region_a = $1 then e.region_b else e.region_a end
     where e.region_a = $1 or e.region_b = $1`,
    [regionId],
  );
  const standing = unitTotal(cleanUnits(region.troops ?? {}));
  const danger = regionExposure(kingdom.id, standing, neighbors);
  if (!danger.exposed && !(captured && (danger.enemyBorder || standing === 0))) return;
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الإقليم مكشوف',
    body: `${region.name} · ${standing === 0 ? 'مفيش حامية' : `فيه ${standing} جندي`}${danger.enemyBorder ? ' وفيه مملكة تانية على الحدود' : ''}. سيب حامية للدفاع.`,
    url: '/',
  });
}
