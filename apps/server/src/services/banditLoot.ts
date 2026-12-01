import {
  banditLoot,
  RESOURCE_IDS,
  settle,
  type BanditLootEffect,
  type ResourceId,
  type TerrainId,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { lockKingdom, writeResources } from './build.ts';
import { resourcesFromRow } from './kingdoms.ts';

/** Loot for clearing bandits from a region, capped by free storage room (moved out of settlements.ts). */
export async function awardBanditLoot(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  at: number,
): Promise<BanditLootEffect> {
  const [land] = await tx.query<{ terrain: TerrainId; x: number; y: number; hasIron: boolean }>(
    'select terrain, has_iron as "hasIron", map_x as x, map_y as y from regions where id = $1',
    [regionId],
  );
  const kingdom = await lockKingdom(tx, kingdomId);
  if (!land || !kingdom) return { goal: 'bandit_loot', taken: {}, overflow: {} };
  const loot = banditLoot(land);
  const stock = { ...resourcesFromRow(kingdom) };
  const taken: Partial<Record<ResourceId, number>> = {};
  const overflow: Partial<Record<ResourceId, number>> = {};
  for (const r of RESOURCE_IDS) {
    const current = settle(stock[r], at);
    const incoming = loot[r] ?? 0;
    const moved = Math.min(incoming, Math.max(0, current.cap - current.amount));
    if (moved) taken[r] = moved;
    if (incoming > moved) overflow[r] = incoming - moved;
    stock[r] = { ...current, amount: current.amount + moved };
  }
  await writeResources(tx, kingdom.id, stock, Math.max(kingdom.resources_updated_at.getTime(), at));
  return { goal: 'bandit_loot', taken, overflow };
}
