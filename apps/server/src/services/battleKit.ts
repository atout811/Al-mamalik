/**
 * Buffs, traps and preparations of a season with `config.battleKit` (owner decision 2026-12-23). What an army carries
 * is fixed when it leaves (`armies.march_kit`); what a region defends with is in `regions.defence_kit` and its trap
 * stays there until an attacker steps on it. Both are private: only the owner reads them.
 */
import {
  DEFAULT_MARCH_KIT,
  DEFAULT_REGION_KIT,
  V6_START_LEVEL,
  MarchKitSchema,
  RegionKitSchema,
  ambushClosedOn,
  ambushFits,
  cleanCountsV6,
  marchKitPrice,
  seasonHasBattleKit,
  seasonHasBattlePlan,
  usesBattlePlan,
  spendStock,
  stockAt,
  trapPrice,
  v6BattleTerrain,
  validKitTrap,
  type BattleKit,
  type CombatRanksLog,
  type ExpeditionProgress,
  type MarchAmbush,
  type MarchKit,
  type RanksFormationSquad,
  type SideAmbush,
  type RegionKit,
  type TerrainId,
  type UtcMillis,
  type V6xTerrain,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { readUnitLevels } from './unitLevels.ts';
import { kingdomHasAssault } from './assaultHold.ts';
import { scheduleDesertion } from './upkeep.ts';

export async function kingdomHasBattleKit(q: Queryable, kingdomId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return seasonHasBattleKit(row?.config);
}

export async function kingdomHasBattlePlan(q: Queryable, kingdomId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return seasonHasBattlePlan(row?.config);
}

/** Targets and the two newer cues belong to the seasons that show them: an older season keeps its own rules. */
export async function assertPlanOrders(
  q: Queryable,
  kingdomId: string,
  squads: readonly RanksFormationSquad[] | undefined,
): Promise<void> {
  if (squads && usesBattlePlan(squads) && !(await kingdomHasBattlePlan(q, kingdomId)))
    throw new ApiError(409, 'unit_unavailable');
}

type Units = Readonly<Record<string, number | undefined>>;

/** The squad a leaving army hides, or null. Refuses one the army cannot spare, or ground with no way round. */
export async function ambushForMarch(
  q: Queryable,
  kingdomId: string,
  kit: MarchKit | undefined,
  units: Units,
  terrain: V6xTerrain,
): Promise<MarchAmbush | null> {
  const hidden = kit?.ambush;
  if (!hidden) return null;
  if (
    ambushClosedOn(terrain) ||
    !ambushFits(cleanCountsV6(units), hidden) ||
    !(await kingdomHasBattlePlan(q, kingdomId))
  )
    throw new ApiError(409, 'ambush_not_allowed');
  return hidden;
}

/** The squad hiding in an army on its way. An army that lost too many soldiers since fights with everyone in line. */
export async function hiddenOnMarch(
  q: Queryable,
  armyId: string,
  units: Units,
  terrain: V6xTerrain,
): Promise<MarchAmbush | null> {
  const [army] = await q.query<{ march_kit: unknown }>(
    "select march_kit from armies where id = $1 and status in ('marching', 'fighting')",
    [armyId],
  );
  const hidden = marchKitFrom(army?.march_kit).ambush;
  return hidden && !ambushClosedOn(terrain) && ambushFits(cleanCountsV6(units), hidden) ? hidden : null;
}

export function regionKitFrom(raw: unknown): RegionKit {
  const parsed = RegionKitSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_REGION_KIT;
}

export function marchKitFrom(raw: unknown): MarchKit {
  const parsed = MarchKitSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_MARCH_KIT;
}

/** A free one won in the ruins goes first, then gold. Changes `progress`; the caller saves it. */
export async function payForKit(
  tx: Queryable,
  kingdomId: string,
  progress: ExpeditionProgress,
  gold: number,
  now: UtcMillis,
): Promise<void> {
  if (gold <= 0) return;
  const free = progress.freeKits ?? 0;
  if (free > 0) {
    progress.freeKits = free - 1;
    return;
  }
  const stock = await lockStock(tx, kingdomId);
  const have = stockAt(stock, now).gold;
  if (have < gold)
    throw new ApiError(409, 'not_enough_resources', { need: { gold }, have: { gold: Math.floor(have) } });
  const paid = spendStock(stock, { gold }, now);
  await writeStock(tx, kingdomId, paid);
  await scheduleDesertion(tx, kingdomId, paid, now);
}

/** Sets what a region defends with and pays for a new trap. Changes `progress`; the caller saves it. */
export async function setRegionKit(
  tx: Queryable,
  kingdomId: string,
  progress: ExpeditionProgress,
  regionId: string,
  next: RegionKit,
  now: UtcMillis,
): Promise<void> {
  const [region] = await tx.query<{
    owner_kingdom_id: string | null;
    terrain: TerrainId;
    defence_kit: unknown;
  }>('select owner_kingdom_id, terrain, defence_kit from regions where id = $1 for update', [regionId]);
  if (!region) throw new ApiError(404, 'region_not_found');
  if (region.owner_kingdom_id !== kingdomId) throw new ApiError(403, 'not_your_region');
  if (next.trap && (await kingdomHasAssault(tx, kingdomId))) throw new ApiError(409, 'unit_unavailable');
  if (next.trap && !validKitTrap(next.trap, v6BattleTerrain(region.terrain)))
    throw new ApiError(409, 'formation_bad_cell');
  await payForKit(tx, kingdomId, progress, trapPrice(regionKitFrom(region.defence_kit).trap, next.trap), now);
  await tx.query('update regions set defence_kit = $2::jsonb where id = $1', [
    regionId,
    JSON.stringify(next),
  ]);
}

/** Fixes what the army carries as it leaves, and takes the price of its preparation. */
export async function departWithKit(
  tx: Queryable,
  kingdomId: string,
  armyId: string,
  kit: MarchKit | undefined,
  progress: ExpeditionProgress,
  now: UtcMillis,
): Promise<{ readonly paid: boolean }> {
  // An assault uses none of it, so nothing is sold.
  const chosen = (await kingdomHasAssault(tx, kingdomId)) ? DEFAULT_MARCH_KIT : (kit ?? DEFAULT_MARCH_KIT);
  const gold = marchKitPrice(chosen);
  await payForKit(tx, kingdomId, progress, gold, now);
  await tx.query(
    'update armies set march_kit = $3::jsonb, march_relic = null where id = $1 and kingdom_id = $2',
    [armyId, kingdomId, JSON.stringify(chosen)],
  );
  return { paid: gold > 0 };
}

export async function withLevel(q: Queryable, kingdomId: string, hidden: MarchAmbush): Promise<SideAmbush> {
  return { ...hidden, level: (await readUnitLevels(q, kingdomId))[hidden.unit] ?? V6_START_LEVEL };
}

/** Both sides' kit for a battle that is really fought. Bandits have none. */
export async function readBattleKit(
  tx: Queryable,
  armyId: string,
  regionId: string,
  defenderId: string | null,
  hidden: MarchAmbush | null = null,
): Promise<BattleKit> {
  const [army] = await tx.query<{ march_kit: unknown; kingdom_id: string }>(
    'select march_kit, kingdom_id from armies where id = $1',
    [armyId],
  );
  const attack = marchKitFrom(army?.march_kit);
  const own: BattleKit = {
    attackerBuff: attack.buff,
    ...(attack.prep ? { attackerPrep: attack.prep } : {}),
    ...(hidden && army ? { ambush: await withLevel(tx, army.kingdom_id, hidden) } : {}),
  };
  if (!defenderId) return own;
  const [region] = await tx.query<{ defence_kit: unknown }>(
    'select defence_kit from regions where id = $1 and owner_kingdom_id = $2 for update',
    [regionId, defenderId],
  );
  const defence = regionKitFrom(region?.defence_kit);
  return { ...own, defenderBuff: defence.buff, ...(defence.trap ? { trap: defence.trap } : {}) };
}

/** A trap somebody stepped on is gone; one that nobody touched waits for the next attack. */
export async function clearSprungTrap(tx: Queryable, regionId: string, log: CombatRanksLog): Promise<void> {
  if (!log.events.some((e) => e.kind === 'kittrap')) return;
  await tx.query(
    `update regions set defence_kit = jsonb_set(defence_kit, '{trap}', 'null'::jsonb)
     where id = $1 and defence_kit is not null`,
    [regionId],
  );
}
