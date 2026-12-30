import { randomUUID } from 'node:crypto';
import {
  addArmyCounts,
  armyName,
  armyTotal,
  ownLandMoveMs,
  ownLandPath,
  splitArmyCounts,
  type SimCounts,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import {
  armyUnits,
  canFoundArmy,
  createArmy,
  homeRegion,
  lockArmy,
  retireArmy,
  setArmyUnits,
  standArmy,
  standingArmy,
  takeRegionTroops,
} from './armyRoster.ts';
import { connectedOwnRegions, placeWithCapitalOverflow } from './arrivalV6.ts';
import { recomputeEconomy } from './build.ts';
import { seasonClock, seasonIsCombatV6 } from './clock.ts';
import { assertGarrisonRoomV6, assertUnitIdsForSeason } from './formationsV6.ts';
import { lockCommandSeason } from './seasonCommand.ts';

export const ARMY_MOVE_EVENT = 'army_move_arrives';
const iso = (at: number) => new Date(at).toISOString();

/** Move chosen troops from one owned region to another along owned roads (no cap). */
export async function moveTroops(
  db: Db,
  kingdomId: string,
  fromRegionId: string,
  toRegionId: string,
  rawUnits: SimCounts,
  at: UtcMillis,
) {
  return db.transaction(async (tx) =>
    moveTroopsIn(
      tx,
      await lockCommandSeason(tx, kingdomId, at),
      kingdomId,
      fromRegionId,
      toRegionId,
      rawUnits,
      at,
    ),
  );
}

/** `moveTroops` inside a transaction that already holds the season. */
export async function moveTroopsIn(
  tx: Queryable,
  season: string,
  kingdomId: string,
  fromRegionId: string,
  toRegionId: string,
  rawUnits: SimCounts,
  at: UtcMillis,
) {
  if (fromRegionId === toRegionId) throw new ApiError(409, 'same_region');
  const owned = new Set(
    (
      await tx.query<{ id: string }>(
        'select id from regions where season_id = $1 and owner_kingdom_id = $2',
        [season, kingdomId],
      )
    ).map((r) => r.id),
  );
  if (!owned.has(fromRegionId) || !owned.has(toRegionId)) throw new ApiError(403, 'not_your_region');
  const units = Object.fromEntries(Object.entries(rawUnits).filter(([, n]) => (n ?? 0) > 0)) as SimCounts;
  if (armyTotal(units) <= 0) throw new ApiError(409, 'bad_units');
  await assertUnitIdsForSeason(tx, season, Object.keys(units));
  if (await seasonIsCombatV6(tx, season)) await assertGarrisonRoomV6(tx, toRegionId, armyTotal(units));
  const roads = await tx.query<{ a: string; b: string }>(
    'select region_a as a, region_b as b from region_adjacency where season_id = $1',
    [season],
  );
  const path = ownLandPath(owned, roads, fromRegionId, toRegionId);
  if (!path) throw new ApiError(409, 'no_road');
  const ms = ownLandMoveMs(path.length - 1, units, await seasonClock(tx, season));
  if (!ms) throw new ApiError(409, 'bad_units');
  await takeRegionTroops(tx, kingdomId, fromRegionId, units, at);
  const arrivesAt = at + ms;
  const legId = randomUUID();
  const [row] = await tx.query<{ id: string }>(
    `insert into armies (season_id, kingdom_id, status, region_id, origin_region_id, target_region_id,
       path, departs_at, arrives_at, leg_id, legacy_detachment, abroad)
     values ($1, $2, 'moving', null, $3, $4, $5, $6, $7, $8, true, false) returning id`,
    [season, kingdomId, fromRegionId, toRegionId, JSON.stringify(path), iso(at), iso(arrivesAt), legId],
  );
  if (!row) throw new Error('move_troops: failed to insert transit army');
  await setArmyUnits(tx, row.id, units);
  const [event] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      season,
      ARMY_MOVE_EVENT,
      JSON.stringify({ armyId: row.id, kingdomId, legId }),
      iso(arrivesAt),
      `army_move:${legId}`,
    ],
  );
  await tx.query('update armies set scheduled_event_id = $2 where id = $1', [row.id, event?.id]);
  await recomputeEconomy(tx, kingdomId, at);
  return { armyId: row.id, path, departsAt: at, arrivesAt, warnAt: null };
}

export async function moveArmy(db: Db, kingdomId: string, armyId: string, target: string, at: UtcMillis) {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, kingdomId, at);
    const army = await standingArmy(tx, kingdomId, armyId);
    if (army.region_id === target) throw new ApiError(409, 'same_region');
    const owned = new Set(
      (
        await tx.query<{ id: string }>(
          'select id from regions where season_id = $1 and owner_kingdom_id = $2',
          [season, kingdomId],
        )
      ).map((r) => r.id),
    );
    if (!owned.has(target)) throw new ApiError(403, 'not_your_region');
    const units = await armyUnits(tx, armyId);
    if (await seasonIsCombatV6(tx, season)) await assertGarrisonRoomV6(tx, target, armyTotal(units));
    const roads = await tx.query<{ a: string; b: string }>(
      'select region_a as a, region_b as b from region_adjacency where season_id = $1',
      [season],
    );
    const path = ownLandPath(owned, roads, army.region_id, target);
    if (!path) throw new ApiError(409, 'no_road');
    const ms = ownLandMoveMs(path.length - 1, units, await seasonClock(tx, season));
    if (!ms) throw new ApiError(409, 'bad_units');
    const arrivesAt = at + ms;
    const legId = randomUUID();
    const [event] = await tx.query<{ id: string }>(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3, $4, $5) returning id`,
      [
        season,
        ARMY_MOVE_EVENT,
        JSON.stringify({ armyId, kingdomId, legId }),
        iso(arrivesAt),
        `army_move:${legId}`,
      ],
    );
    await tx.query(
      `update armies set status = 'moving', region_id = null, origin_region_id = $2, target_region_id = $3,
         path = $4, departs_at = $5, arrives_at = $6, leg_id = $7, scheduled_event_id = $8 where id = $1`,
      [armyId, army.region_id, target, JSON.stringify(path), iso(at), iso(arrivesAt), legId, event?.id],
    );
    return { armyId, path, departsAt: at, arrivesAt, warnAt: null };
  });
}

export async function completeArmyMove(tx: Queryable, payload: Record<string, unknown>, at: UtcMillis) {
  if (typeof payload.armyId !== 'string') throw new Error('army_move_arrives: payload has no armyId');
  const army = await lockArmy(tx, payload.armyId);
  if (!army || army.status !== 'moving' || army.leg_id !== payload.legId) return;
  const units = await armyUnits(tx, army.id);
  const home = await homeRegion(tx, army.kingdom_id, [army.target_region_id, army.origin_region_id]);
  if (home && armyTotal(units)) {
    if (await seasonIsCombatV6(tx, army.season_id)) {
      // Clear this moving army's units first so regionLoadV6(home) does not double-count it against itself.
      await setArmyUnits(tx, army.id, {});
      const around = await connectedOwnRegions(tx, army.season_id, army.kingdom_id, home);
      const { left } = await placeWithCapitalOverflow(
        tx,
        army.season_id,
        army.kingdom_id,
        [home, ...around],
        units,
        at,
      );
      await setArmyUnits(tx, army.id, left);
      if (armyTotal(left) > 0) {
        await tx.query(
          `update armies set status = 'standing', region_id = $2, abroad = false, scheduled_event_id = null, legacy_detachment = false
           where id = $1`,
          [army.id, home],
        );
      } else {
        await retireArmy(tx, army.id, at);
      }
    } else {
      await standArmy(tx, army, home, at);
    }
  } else await retireArmy(tx, army.id, at);
  await recomputeEconomy(tx, army.kingdom_id, at);
}

export async function detachArmy(tx: Queryable, kingdomId: string, armyId: string, units: SimCounts) {
  const army = await standingArmy(tx, kingdomId, armyId);
  if (!(await canFoundArmy(tx, kingdomId))) throw new ApiError(409, 'too_many_armies');
  const split = splitArmyCounts(await armyUnits(tx, armyId), units);
  if (!split)
    throw new ApiError(409, 'bad_units', {
      hint: 'Choose available soldiers and leave some in the original army.',
    });
  await setArmyUnits(tx, armyId, split.remaining);
  return createArmy(tx, kingdomId, army.region_id, split.detached);
}

export async function splitArmy(db: Db, kingdomId: string, armyId: string, units: SimCounts, at: UtcMillis) {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    return { armyId: await detachArmy(tx, kingdomId, armyId, units) };
  });
}

export async function mergeArmies(
  db: Db,
  kingdomId: string,
  armyId: string,
  sourceId: string,
  at: UtcMillis,
) {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    if (armyId === sourceId) throw new ApiError(409, 'bad_request', { hint: 'Choose two different armies.' });
    const target = await standingArmy(tx, kingdomId, armyId);
    const source = await standingArmy(tx, kingdomId, sourceId);
    if (target.region_id !== source.region_id)
      throw new ApiError(409, 'bad_request', { hint: 'Both armies must stand in the same region.' });
    await setArmyUnits(tx, armyId, addArmyCounts(await armyUnits(tx, armyId), await armyUnits(tx, sourceId)));
    await setArmyUnits(tx, sourceId, {});
    await retireArmy(tx, sourceId, at);
    return { armyId };
  });
}

export async function renameArmy(db: Db, kingdomId: string, armyId: string, raw: string, at: UtcMillis) {
  const name = armyName(raw);
  if (!name) throw new ApiError(400, 'bad_request', { hint: 'Use a short name with letters or numbers.' });
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const a = await lockArmy(tx, armyId);
    if (!a || a.kingdom_id !== kingdomId || a.status === 'done') throw new ApiError(404, 'not_found');
    await tx.query('update armies set name = $2 where id = $1', [armyId, name]);
    return { armyId, name };
  });
}
