/**
 * The war rules of a season with `config.warRules` (owner decision 2026-12-29). Every function here does nothing in an
 * older season, so callers never ask which rules apply.
 */
import {
  besiegedRegions,
  isInnerRegion,
  newlyBesieged,
  refillNeed,
  refillShare,
  seasonHasWarRules,
  siegeTitle,
  warTrainFactor,
  type UtcMillis,
  type WarMap,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { regionTroops } from './armyRoster.ts';
import { connectedOwnRegions, isCoreRegion } from './arrivalV6.ts';
import { moveTroopsIn } from './freeArmies.ts';
import { regionSoldiersV6 } from './formationsV6.ts';
import { addInbox } from './inbox.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';

export async function kingdomHasWarRules(q: Queryable, kingdomId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return seasonHasWarRules(row?.config);
}

async function warMap(q: Queryable, kingdomId: string): Promise<WarMap> {
  const [k] = await q.query<{ season_id: string; capital_region_id: string | null }>(
    'select season_id, capital_region_id from kingdoms where id = $1',
    [kingdomId],
  );
  const regions = await q.query<{ id: string; ownerId: string | null }>(
    'select id, owner_kingdom_id as "ownerId" from regions where season_id = $1',
    [k?.season_id],
  );
  const roads = await q.query<{ a: string; b: string }>(
    'select region_a as a, region_b as b from region_adjacency where season_id = $1',
    [k?.season_id],
  );
  return { kingdomId, capitalId: k?.capital_region_id ?? null, regions, roads };
}

/** What multiplies the training time in each of `regionIds` (1 in an older season). */
export async function trainFactors(
  q: Queryable,
  kingdomId: string,
  regionIds: readonly string[],
): Promise<Map<string, number>> {
  if (!regionIds.length || !(await kingdomHasWarRules(q, kingdomId))) return new Map();
  const cut = new Set(besiegedRegions(await warMap(q, kingdomId)));
  return new Map(regionIds.map((id) => [id, warTrainFactor(!cut.has(id))]));
}

/** The same for one region. A batch keeps the time it started with, whatever happens to the road later. */
export const regionTrainFactor = async (q: Queryable, kingdomId: string, regionId: string): Promise<number> =>
  (await trainFactors(q, kingdomId, [regionId])).get(regionId) ?? 1;

/** One army on the road per kingdom and target, until its battle is over (waiting out the protection hour counts). */
export async function assertOneArmy(q: Queryable, kingdomId: string, targetId: string): Promise<void> {
  if (!(await kingdomHasWarRules(q, kingdomId))) return;
  const [busy] = await q.query(
    `select 1 from armies where kingdom_id = $1 and target_region_id = $2 and status in ('marching', 'fighting')
     limit 1`,
    [kingdomId, targetId],
  );
  if (busy) throw new ApiError(409, 'army_already_sent');
}

/**
 * Soldiers walk to `regionId` from the nearest connected inner regions until 100 stand there. The capital and the core
 * count as inner. A region with an enemy army on its way gives nobody.
 */
export async function refillFromInside(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  regionId: string,
  at: UtcMillis,
): Promise<void> {
  if (!(await kingdomHasWarRules(tx, kingdomId))) return;
  const [region] = await tx.query<{ refill_off: boolean }>('select refill_off from regions where id = $1', [
    regionId,
  ]);
  if (!region || region.refill_off) return;
  let need = refillNeed(await regionSoldiersV6(tx, regionId));
  if (need <= 0) return;
  const map = await warMap(tx, kingdomId);
  const threatened = new Set(
    (
      await tx.query<{ id: string }>(
        `select target_region_id as id from armies
         where season_id = $1 and kingdom_id <> $2 and status = 'marching' and target_region_id is not null`,
        [seasonId, kingdomId],
      )
    ).map((r) => r.id),
  );
  for (const from of await connectedOwnRegions(tx, seasonId, kingdomId, regionId)) {
    if (threatened.has(from)) continue;
    if (!isInnerRegion(map, from) && !(await isCoreRegion(tx, from))) continue;
    const units = refillShare(await regionTroops(tx, from), need);
    if (!units) continue;
    await moveTroopsIn(tx, seasonId, kingdomId, from, regionId, units, at);
    need -= Object.values(units).reduce((n, v) => n + (v ?? 0), 0);
    if (need <= 0) return;
  }
}

/** Tells a kingdom which of its regions lost their road to the capital when it lost `lost`. */
export async function noticeSiege(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  lost: readonly string[],
  at: UtcMillis,
): Promise<void> {
  if (!(await kingdomHasWarRules(tx, kingdomId))) return;
  const cut = newlyBesieged(await warMap(tx, kingdomId), lost);
  if (!cut.length) return;
  const names = new Map(
    (
      await tx.query<{ id: string; name: string }>(
        'select id, name from regions where season_id = $1 and id = any($2::uuid[]) order by name',
        [seasonId, [...cut, ...lost]],
      )
    ).map((r) => [r.id, r.name]),
  );
  const nameOf = (ids: readonly string[]) => ids.map((id) => names.get(id) ?? '');
  await addInbox(
    tx,
    kingdomId,
    'siege',
    `${lost.join(',')}:${at}`,
    { regionName: nameOf(lost).join('، '), cut: nameOf(cut) },
    at,
  );
  const [k] = await tx.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    kingdomId,
  ]);
  if (k)
    await enqueuePush(tx, k.player_id, {
      kind: 'siege',
      title: siegeTitle(cut.length),
      body: `${nameOf(cut).join('، ')}. رجّع الطريق للعاصمة`,
      url: '/',
    });
}

/** Turns the walk-in of soldiers from inside on or off for one own region. */
export async function setRefill(
  db: Db,
  kingdomId: string,
  regionId: string,
  on: boolean,
  now: UtcMillis,
): Promise<{ on: boolean }> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    if (!(await kingdomHasWarRules(tx, kingdomId))) throw new ApiError(409, 'unit_unavailable');
    const done = await tx.query(
      'update regions set refill_off = $3 where id = $1 and owner_kingdom_id = $2 returning id',
      [regionId, kingdomId, !on],
    );
    if (!done.length) throw new ApiError(403, 'not_your_region');
    return { on };
  });
}
