import { randomUUID } from 'node:crypto';
import {
  neutralGarrisonAt,
  isHomeCamp,
  type BanditLootEffect,
  CAPITAL_SIEGE,
  MS_PER_HOUR,
  staffCapitalPosts,
  FORTS,
  DEFAULT_REGION_FIELD_ORDERS,
  findRoute,
  marchArrival,
  fieldBattleDefence,
  fieldStanceAt,
  hostileFort,
  simulateBattleV2,
  unitTotal,
  UNITS,
  type DefenceGarrison,
  type ApproachSide,
  type RegionFieldOrders,
  type SiegeDefenceRules,
  type SimPiece,
  type AttackPlanV2,
  type AttackGoal,
  type SiegeLog,
  type TerrainId,
  type UnitCounts,
  type UtcMillis,
  VASSALAGE,
  RESOURCES,
  SCOUTING,
  battleDurationMs,
  battleEndsAt,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { refreshEconomy, stationArmy } from './army.ts';
import { applyRaid, clearStaffing } from './sites.ts';
import { applyGoal, persistSiegeDamage, type GoalEffect } from './raids.ts';
import { lockKingdom } from './build.ts';
import { loadGarrison } from './garrison.ts';
import { cleanUnits, type KingdomRow } from './kingdoms.ts';
import { warnExposure } from './exposure.ts';
import { enqueuePush } from './push.ts';
import { endSiege } from './siege.ts';
import { beginVassalage, freeVassal } from './vassal.ts';
import { fieldEntrySide, fortRegions } from './regionField.ts';
import { citadelFell, isLeader, strengthOf } from './lateGame.ts';
import { awardBanditLoot } from './settlements.ts';
import { settlePeople } from './popularity.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export interface ArrivingArmy {
  readonly id: string;
  readonly units: Record<string, number>;
  readonly origin_region_id: string | null;
  readonly target_region_id: string;
  readonly target_name: string;
  readonly owner_kingdom_id: string | null;
  readonly previousRegionId?: string | null;
  readonly entrySide?: ApproachSide | null;
  /** The attacker's drawn plan (empty = lazy attack). */
  readonly plan?: AttackPlanV2;
  /** Raid this site on a win instead of taking the region (M5 step 5). */
  readonly raidSite?: string;
  /** Plunder or burn instead of taking the region (M5 step 8). */
  readonly goal?: AttackGoal;
  readonly burnTarget?: string;
}

/** Sends survivors of a lost battle back to where they came from. Without a route they disband. */
export async function retreat(
  tx: Queryable,
  kingdom: KingdomRow,
  units: UnitCounts,
  from: string,
  to: string | null,
  at: UtcMillis,
  armyId?: string,
  nearestOwned = false,
): Promise<void> {
  if ((!to && !nearestOwned) || unitTotal(units) === 0) {
    if (armyId) await tx.query('delete from armies where id = $1', [armyId]);
    return;
  }
  if (to === from) {
    if (armyId) await stationArmy(tx, kingdom, armyId, from, units);
    return;
  }
  const regions = (await fortRegions(tx, kingdom.season_id)).filter(
    (r) => r.id === from || !hostileFort(r, kingdom.id),
  );
  // Edges passing through a removed region must be removed in both directions.
  const allowed = new Set(regions.map((r) => r.id));
  const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [kingdom.season_id],
  );
  const roads = edges
    .filter((e) => allowed.has(e.region_a) && allowed.has(e.region_b))
    .map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river }));
  const route = nearestOwned
    ? regions
        .filter((region) => region.id !== from && region.ownerKingdomId === kingdom.id)
        .flatMap((region) => {
          const path = findRoute(regions, roads, from, region.id);
          return path ? [{ ...path, destination: region.id }] : [];
        })
        .sort((a, b) => a.hours - b.hours || a.destination.localeCompare(b.destination))[0]
    : to && findRoute(regions, roads, from, to);
  if (!route) {
    if (armyId) await tx.query('delete from armies where id = $1', [armyId]);
    return;
  }
  const arrivesAt = marchArrival(at, route.hours, units);
  const routeValues = [
    JSON.stringify(units),
    from,
    route.path.at(-1),
    JSON.stringify(route.path),
    iso(at),
    iso(arrivesAt),
  ];
  if (armyId) {
    await tx.query(
      `update armies set status = 'marching', units = $2::jsonb, region_id = null, origin_region_id = $3,
       target_region_id = $4, path = $5::jsonb, departs_at = $6, arrives_at = $7, mode = 'assault',
       is_returning = true, return_start_fraction = 0 where id = $1`,
      [armyId, ...routeValues],
    );
  } else {
    const [army] = await tx.query<{ id: string }>(
      `insert into armies (season_id, kingdom_id, status, units, origin_region_id, target_region_id, path, departs_at, arrives_at, is_returning)
        values ($1, $2, 'marching', $3::jsonb, $4, $5, $6::jsonb, $7, $8, true) returning id`,
      [kingdom.season_id, kingdom.id, ...routeValues],
    );
    if (!army) throw new Error('returning army insert returned nothing');
    armyId = army.id;
  }
  const [event] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
    [
      kingdom.season_id,
      JSON.stringify({ kingdomId: kingdom.id, armyId, returning: true }),
      iso(arrivesAt),
      `army_return:${armyId}:${randomUUID()}`,
    ],
  );
  await tx.query('update armies set scheduled_event_id = $2 where id = $1', [armyId, event?.id]);
}

export const unitsText = (u: UnitCounts): string => {
  const parts = Object.entries(u)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([id, n]) => `${n} ${UNITS[id as keyof typeof UNITS].nameAr}`);
  return parts.length ? parts.join('، ') : 'لا أحد';
};

/** What stands in a region when it is attacked: fort pieces, garrison split and the troops in it. */
export async function loadDefence(
  tx: Queryable,
  regionId: string,
  terrain: TerrainId,
  neutralGarrison: Record<string, number>,
  defender: KingdomRow | undefined,
  orders: RegionFieldOrders | null,
  at?: UtcMillis,
  attackerId?: string,
): Promise<{ layout: readonly SimPiece[]; garrison: DefenceGarrison; field?: SiegeDefenceRules['field'] }> {
  if (!defender) {
    const units = cleanUnits(neutralGarrison);
    return fieldBattleDefence(terrain, 0, units);
  }
  const [row] = await tx.query<{ units: Record<string, number> }>(
    `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
    [defender.id, regionId],
  );
  const units = cleanUnits(row?.units ?? {});
  if (defender.capital_region_id === regionId) {
    const pieces = await tx.query<SimPiece>(
      'select kind, col, row, hp from fortifications where kingdom_id = $1 and hp > 0 order by row, col',
      [defender.id],
    );
    const garrison = await loadGarrison(tx, defender.id);
    const lastActive = defender.last_active_at?.getTime() ?? defender.starts_at.getTime();
    const absent = at !== undefined && at - lastActive >= CAPITAL_SIEGE.defenceModeAfterHours * MS_PER_HOUR;
    return {
      layout: pieces,
      garrison:
        absent && defender.standing_defence
          ? staffCapitalPosts(
              garrison,
              pieces.filter((p) => (p.hp ?? FORTS[p.kind].hp) > 0),
            )
          : garrison,
    };
  }
  const [fort] = await tx.query<{ level: number }>(
    `select level from buildings where region_id = $1 and kingdom_id = $2 and type = 'fort'`,
    [regionId, defender.id],
  );
  const lastActive = defender.last_active_at?.getTime() ?? defender.starts_at.getTime();
  const stance = fieldStanceAt(terrain, orders, lastActive, at ?? lastActive);
  const [recon] =
    stance === 'ambush' && attackerId && at !== undefined
      ? await tx.query<{ seen_at: Date }>(
          `select seen_at from border_scouts where kingdom_id = $1 and region_id = $2 and owner_id = $3
         and seen_at > $4 and seen_at <= $5`,
          [attackerId, regionId, defender.id, iso(at - SCOUTING.freshHours * MS_PER_HOUR), iso(at)],
        )
      : [];
  return fieldBattleDefence(terrain, fort?.level ?? 0, units, { stance }, !!recon);
}

/** Writes a battle row; the log is a v2 SiegeLog. */
export async function storeBattle(
  tx: Queryable,
  row: {
    seasonId: string;
    regionId: string;
    attackerId: string;
    defenderId: string | null;
    result: 'attacker_won' | 'defender_won';
    captured: boolean;
    goal?: AttackGoal;
    outcome?: 'captured' | 'vassalised' | 'rebellion' | 'liberated' | null;
    seed: string;
    log: SiegeLog;
    at: UtcMillis;
    /** The winner beat a #1 kingdom. Worked out from the live ranking when not given. */
    vsLeader?: boolean;
  },
): Promise<void> {
  const vsLeader =
    row.vsLeader ??
    (await isLeader(
      tx,
      row.seasonId,
      row.result === 'attacker_won' ? row.defenderId : row.defenderId ? row.attackerId : null,
      row.at,
    ));
  await tx.query(
    `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, result, captured, seed, log, fought_at, vs_leader, outcome, goal)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12)`,
    [
      row.seasonId,
      row.regionId,
      row.attackerId,
      row.defenderId,
      row.result,
      row.captured,
      row.seed,
      JSON.stringify(row.log),
      iso(row.at),
      vsLeader,
      row.outcome ?? null,
      row.goal ?? 'capture',
    ],
  );
}

/**
 * A region fell (battle won or the defender surrendered). An ordinary region changes hands with its
 * buildings. A capital stays with its owner, who becomes the attacker's vassal (GDD § التبعية).
 */
export async function takeRegion(
  tx: Queryable,
  attacker: KingdomRow,
  defender: KingdomRow | undefined,
  regionId: string,
  at: UtcMillis,
): Promise<'captured' | 'vassalised'> {
  if (defender && defender.capital_region_id === regionId) {
    await beginVassalage(tx, attacker, defender, at);
    return 'vassalised';
  }
  await tx.query('delete from border_scouts where region_id = $1', [regionId]);
  await clearStaffing(tx, regionId);
  await tx.query(
    'update regions set owner_kingdom_id = $2, neutral_garrison = $3::jsonb, field_orders = $4::jsonb where id = $1',
    [regionId, attacker.id, '{}', JSON.stringify(DEFAULT_REGION_FIELD_ORDERS)],
  );
  if (defender) {
    await tx.query('update buildings set kingdom_id = $2 where region_id = $1 and kingdom_id = $3', [
      regionId,
      attacker.id,
      defender.id,
    ]);
    await tx.query(
      `update scheduled_events set status = 'cancelled' where status = 'pending' and id in (
         select scheduled_event_id from build_queue
         where region_id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress'))`,
      [regionId, defender.id],
    );
    await tx.query(
      `update build_queue set status = 'cancelled', position = null
       where region_id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress')`,
      [regionId, defender.id],
    );
  }
  const [taken] = await tx.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [
    regionId,
  ]);
  if (taken?.terrain === 'great_citadel')
    await citadelFell(tx, attacker.season_id, attacker.name, defender?.name ?? null, at);
  await warnExposure(tx, attacker, regionId);
  return 'captured';
}

/**
 * A marching army reached a neutral or foreign region: run sim v2 once against the defender's real
 * layout, garrison and rule (a preset from fort level + terrain for regions), store the v2 log, apply
 * casualties, and hand the region over on a win. A fallen capital makes its owner a vassal.
 */
export async function resolveBattle(
  tx: Queryable,
  attacker: KingdomRow,
  army: ArrivingArmy,
  at: UtcMillis,
): Promise<void> {
  const regionId = army.target_region_id;
  // Normal command writes lock the kingdom before its region. Use the same order for a battle.
  const warnedDefender =
    army.owner_kingdom_id && army.owner_kingdom_id !== attacker.id
      ? await lockKingdom(tx, army.owner_kingdom_id)
      : undefined;
  const [region] = await tx.query<{
    terrain: TerrainId;
    map_x: number;
    map_y: number;
    neutral_garrison: Record<string, number>;
    field_orders: RegionFieldOrders | null;
    owner_kingdom_id: string | null;
  }>(
    'select terrain, map_x, map_y, neutral_garrison, field_orders, owner_kingdom_id from regions where id = $1 for update',
    [regionId],
  );
  if (!region) return;
  const defenderId = region.owner_kingdom_id;
  if (defenderId === attacker.id) {
    await stationArmy(tx, attacker, army.id, regionId, cleanUnits(army.units));
    await refreshEconomy(tx, attacker, at);
    return;
  }
  const holder =
    warnedDefender?.id === defenderId
      ? warnedDefender
      : defenderId
        ? await lockKingdom(tx, defenderId)
        : undefined;
  if (
    (defenderId && defenderId === attacker.overlord_kingdom_id) ||
    (holder?.overlord_kingdom_id === attacker.id && holder.capital_region_id !== regionId)
  ) {
    await retreat(tx, attacker, cleanUnits(army.units), regionId, army.origin_region_id, at, army.id);
    await refreshEconomy(tx, attacker, at);
    return;
  }

  const isCapital = holder?.capital_region_id === regionId;
  const occupier =
    isCapital && holder.overlord_kingdom_id ? await lockKingdom(tx, holder.overlord_kingdom_id) : undefined;
  if (isCapital) {
    const until = holder.protected_until?.getTime() ?? 0;
    if (occupier?.id === attacker.id || until > at) {
      await retreat(tx, attacker, cleanUnits(army.units), regionId, army.origin_region_id, at, army.id);
      await refreshEconomy(tx, attacker, at);
      await enqueuePush(tx, attacker.player_id, {
        title: 'رجع الجيش',
        body: `عاصمة ${holder.name} محمية دلوقتي، فرجع جيشك من غير قتال`,
        url: '/',
      });
      return;
    }
  }

  const defender = occupier ?? holder;
  const [lastBanditFight] = defenderId
    ? []
    : await tx.query<{ at: Date | null }>(
        "select max(fought_at) as at from battles where status = 'done' and region_id = $1 and defender_kingdom_id is null",
        [regionId],
      );
  const def = await loadDefence(
    tx,
    regionId,
    region.terrain,
    neutralGarrisonAt(
      region.terrain,
      cleanUnits(region.neutral_garrison),
      lastBanditFight?.at?.getTime() ?? attacker.starts_at.getTime(),
      at,
      { startsAt: attacker.starts_at.getTime(), endsAt: attacker.ends_at.getTime() },
      isHomeCamp({ terrain: region.terrain, x: region.map_x, y: region.map_y }),
    ),
    defender,
    region.field_orders,
    at,
    attacker.id,
  );
  // Ranking before this fight changes anything: beating the #1 kingdom earns the 1.5x bounty.
  const attackerIsLeader = await isLeader(tx, attacker.season_id, attacker.id, at);
  const defenderIsLeader = await isLeader(tx, attacker.season_id, defender?.id ?? null, at);
  const attackerStrength = await strengthOf(tx, attacker.id);
  const fortified =
    defender?.capital_region_id === regionId &&
    def.layout.some(
      (p) => ['wall', 'gate', 'tower'].includes(FORTS[p.kind].limitGroup) && (p.hp ?? FORTS[p.kind].hp) > 0,
    );
  const defenderStrength = Math.round(
    (await strengthOf(tx, defender?.id ?? null)) * (fortified ? CAPITAL_SIEGE.fortifiedDefenceMultiplier : 1),
  );
  const plan = def.field
    ? {
        ...army.plan,
        side:
          army.entrySide ??
          (await fieldEntrySide(tx, army.previousRegionId ?? army.origin_region_id, regionId)),
      }
    : (army.plan ?? {});
  const seed = `battle:${army.id}:${at}`;
  const { result, log } = simulateBattleV2(
    cleanUnits(army.units),
    plan,
    def.layout,
    def.garrison,
    {
      terrain: region.terrain,
      ...(def.field ? { field: def.field } : {}),
      ...(attackerStrength !== 1000 ? { attackerStrengthPermille: attackerStrength } : {}),
      ...(defenderStrength !== 1000 ? { defenderStrengthPermille: defenderStrength } : {}),
    },
    seed,
  );
  // The fight takes game time: store the whole log now, apply its outcome when the time is up.
  const durationMs = battleDurationMs(log.endTick, isCapital);
  const endsAt = battleEndsAt(at, durationMs);
  const [battle] = await tx.query<{ id: string }>(
    `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, result, captured, seed, log,
                          fought_at, vs_leader, status, started_at, ends_at, pending)
     values ($1, $2, $3, $4, $5, false, $6, $7::jsonb, $8, false, 'running', $9, $8, $10::jsonb) returning id`,
    [
      attacker.season_id,
      regionId,
      attacker.id,
      defender?.id ?? null,
      result,
      seed,
      JSON.stringify(log),
      iso(endsAt),
      iso(at),
      JSON.stringify({
        armyId: army.id,
        targetName: army.target_name,
        ...(army.raidSite ? { raidSite: army.raidSite } : {}),
        ...(army.goal ? { goal: army.goal, sent: unitTotal(log.attackerBefore) } : {}),
        ...(army.burnTarget ? { burnTarget: army.burnTarget } : {}),
        attackerIsLeader,
        defenderIsLeader,
      }),
    ],
  );
  if (!battle) throw new Error('battle insert returned nothing');
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'battle_end', $2::jsonb, $3, $4)`,
    [
      attacker.season_id,
      JSON.stringify({
        kingdomId: attacker.id,
        otherKingdomId: defender?.id ?? null,
        holderKingdomId: holder?.id ?? null,
        battleId: battle.id,
      }),
      iso(endsAt),
      `battle_end:${battle.id}`,
    ],
  );
  await enqueuePush(tx, attacker.player_id, {
    title: 'المعركة بدأت',
    body: `معركة ${army.target_name} بدأت — اتفرج دلوقتي`,
    url: '/',
  });
  if (defender)
    await enqueuePush(tx, defender.player_id, {
      title: isCapital ? 'الهجوم على عاصمتك بدأ' : `الهجوم على ${army.target_name} بدأ`,
      body: isCapital
        ? `الهجوم على عاصمتك بدأ — اتفرج دلوقتي. ${attacker.name} على الأسوار`
        : `${attacker.name} بيهاجم ${army.target_name} — اتفرج دلوقتي`,
      url: '/',
    });
}

/** Put an arriving army off until the fight already running in the region is over. True when it was moved. */
export async function deferForRunningBattle(
  tx: Queryable,
  kingdom: KingdomRow,
  armyId: string,
  regionId: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const [running] = await tx.query<{ ends_at: Date }>(
    `select ends_at from battles where region_id = $1 and status = 'running' order by ends_at desc limit 1`,
    [regionId],
  );
  if (!running) return false;
  const at = running.ends_at.getTime() + 60_000;
  const [event] = await tx.query<{ id: number }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
    [kingdom.season_id, JSON.stringify(payload), iso(at), `army_wait_battle:${armyId}:${randomUUID()}`],
  );
  await tx.query('update armies set arrives_at = $2, scheduled_event_id = $3 where id = $1', [
    armyId,
    iso(at),
    event?.id,
  ]);
  return true;
}

/**
 * The time of a running battle is up (scheduled `battle_end`): apply the stored result. Safe to run twice, it does
 * nothing unless the battle is still running.
 */
const goalText = (effect: GoalEffect | null, name: string): string => {
  if (effect?.goal === 'plunder') {
    if (effect.total <= 0) return `كسر جيشك دفاع ${name} بس مفيش حاجة تتاخد`;
    const list = Object.entries(effect.taken)
      .map(([r, n]) => `${n} ${RESOURCES.find((x) => x.id === r)?.nameAr ?? r}`)
      .join('، ');
    return `نجح النهب في ${name}: خدت ${list}`;
  }
  if (effect?.goal === 'burn' && !effect.nothing)
    return `${effect.level >= 2 ? 'اتحرق' : 'اتضرب'} الهدف في ${name} وجيشك رجع`;
  return `كسر جيشك دفاع ${name} بس الهدف مكانش موجود`;
};

export async function finishBattle(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const at = firesAt;
  const [row] = await tx.query<{
    id: string;
    region_id: string;
    attacker_kingdom_id: string;
    result: 'attacker_won' | 'defender_won';
    log: SiegeLog;
    pending: {
      armyId: string;
      targetName: string;
      raidSite?: string;
      goal?: AttackGoal;
      burnTarget?: string;
      sent?: number;
      attackerIsLeader: boolean;
      defenderIsLeader: boolean;
    };
  }>(
    `select id, region_id, attacker_kingdom_id, result, log, pending from battles
     where id = $1 and status = 'running' for update`,
    [String(payload['battleId'])],
  );
  if (!row) return;
  const regionId = row.region_id;
  const log = row.log;
  const result = row.result;
  const { armyId, targetName, attackerIsLeader, defenderIsLeader } = row.pending;
  const raidSite = row.pending.raidSite;
  const goal = row.pending.goal;
  const attacker = await lockKingdom(tx, row.attacker_kingdom_id);
  const [region] = await tx.query<{ owner_kingdom_id: string | null }>(
    'select owner_kingdom_id from regions where id = $1 for update',
    [regionId],
  );
  if (!attacker || !region) {
    await tx.query(`update battles set status = 'done', pending = null where id = $1`, [row.id]);
    return;
  }
  const holder = region.owner_kingdom_id ? await lockKingdom(tx, region.owner_kingdom_id) : undefined;
  const isCapital = holder?.capital_region_id === regionId;
  const occupier =
    isCapital && holder?.overlord_kingdom_id ? await lockKingdom(tx, holder.overlord_kingdom_id) : undefined;
  const defender = occupier ?? holder;
  const [marching] = await tx.query<{ origin_region_id: string | null }>(
    'select origin_region_id from armies where id = $1',
    [armyId],
  );
  const army = { id: armyId, target_name: targetName, origin_region_id: marching?.origin_region_id ?? null };
  const won = result === 'attacker_won';

  // Defender side: survivors stay, or the stationed army / bandit garrison is gone.
  if (defender) {
    const [standing] = await tx.query<{ id: string }>(
      "select id from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'",
      [defender.id, regionId],
    );
    if (standing && (log.ending === 'defender_retreat' || (won && occupier))) {
      await retreat(
        tx,
        defender,
        log.defenderAfter,
        regionId,
        isCapital ? defender.capital_region_id : null,
        at,
        standing.id,
        !isCapital,
      );
    } else if (won || unitTotal(log.defenderAfter) === 0)
      await tx.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
        defender.id,
        regionId,
      ]);
    else
      await tx.query(
        `update armies set units = $3::jsonb where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
        [defender.id, regionId, JSON.stringify(log.defenderAfter)],
      );
  } else {
    await tx.query('update regions set neutral_garrison = $2::jsonb where id = $1', [
      regionId,
      JSON.stringify(log.defenderAfter),
    ]);
  }

  if (holder && isCapital && log.structures.length > 0) await persistSiegeDamage(tx, holder.id, log);

  let fate: 'captured' | 'vassalised' | 'liberated' | null = null;
  let raided: Awaited<ReturnType<typeof applyRaid>> = null;
  let effect: GoalEffect | null = null;
  const isGoalRaid = (goal === 'plunder' || goal === 'burn') && won;
  const isRaid = (!!raidSite && won && !!holder && !isCapital && !occupier) || isGoalRaid;
  if (isGoalRaid) {
    // Plunder or burn: the garrison fell, but the region stays with its owner and the army goes home.
    if (holder && !occupier && holder.id !== attacker.id)
      effect = await applyGoal(tx, {
        goal,
        burnTarget: row.pending.burnTarget,
        attacker,
        owner: holder,
        regionId,
        isCapital,
        survivors: unitTotal(log.attackerAfter),
        sent: row.pending.sent ?? unitTotal(log.attackerBefore),
        at,
      });
    await retreat(tx, attacker, log.attackerAfter, regionId, army.origin_region_id, at, army.id);
  } else if (isRaid && holder && raidSite) {
    // A raid: the normal fight against the garrison is won, but the region stays with its owner.
    raided = await applyRaid(tx, attacker, holder, regionId, raidSite, at);
    await retreat(tx, attacker, log.attackerAfter, regionId, army.origin_region_id, at, army.id);
  } else if (won && occupier && holder) {
    await freeVassal(tx, holder, occupier, at);
    fate = 'liberated';
    await retreat(tx, attacker, log.attackerAfter, regionId, army.origin_region_id, at, army.id);
  } else if (won) {
    await settlePeople(tx, attacker, at);
    if (defender) await settlePeople(tx, defender, at);
    await stationArmy(tx, attacker, army.id, regionId, log.attackerAfter);
    fate = await takeRegion(tx, attacker, defender, regionId, at);
  } else {
    await retreat(tx, attacker, log.attackerAfter, regionId, army.origin_region_id, at, army.id);
  }

  // A siege on this region ends when it falls, or when its own besieger stormed it.
  const sieges = await tx.query<{ id: string; besieger_kingdom_id: string }>(
    `select id, besieger_kingdom_id from sieges where region_id = $1 and status = 'active'`,
    [regionId],
  );
  for (const s of sieges) {
    if (s.besieger_kingdom_id === attacker.id) await endSiege(tx, s.id, 'assaulted', at);
    else if (won) await endSiege(tx, s.id, 'broken', at);
  }

  // Refresh capacity after capture, then fit the loot into the new storage room.
  const banditCapture = fate === 'captured' && !holder && unitTotal(log.defenderBefore) > 0;
  if (banditCapture) {
    await refreshEconomy(tx, (await lockKingdom(tx, attacker.id)) ?? attacker, at);
  }
  const loot: BanditLootEffect | null = banditCapture
    ? await awardBanditLoot(tx, attacker.id, regionId, at)
    : null;
  await tx.query(
    `update battles set status = 'done', result = $2, captured = $3, outcome = $4, vs_leader = $5, fought_at = $6, pending = null,
       goal = $7, effect = $8::jsonb
     where id = $1`,
    [
      row.id,
      result,
      won && !occupier && !isRaid,
      fate,
      won ? defenderIsLeader : attackerIsLeader,
      iso(at),
      goal ?? (raidSite ? 'plunder' : 'capture'),
      effect || loot ? JSON.stringify(effect ?? loot) : null,
    ],
  );

  // A victory can move stock or change population. Settle from the latest rows.
  if (!banditCapture)
    await refreshEconomy(tx, won ? ((await lockKingdom(tx, attacker.id)) ?? attacker) : attacker, at);
  if (defender)
    await refreshEconomy(tx, won ? ((await lockKingdom(tx, defender.id)) ?? defender) : defender, at);

  const lost = (before: UnitCounts, after: UnitCounts) => unitTotal(before) - unitTotal(after);
  const what =
    fate === 'liberated'
      ? `حرر جيشك عاصمة ${holder?.name ?? ''}`
      : fate === 'vassalised'
        ? `سقطت عاصمة ${holder?.name ?? ''}`
        : `احتلّ جيشك ${army.target_name}`;
  await enqueuePush(tx, attacker.player_id, {
    title: won ? 'نصر!' : 'هزيمة',
    body: isGoalRaid
      ? goalText(effect, army.target_name)
      : isRaid
        ? raided
          ? `نجحت الغارة على ${army.target_name}: خدت ${Math.round(raided.stolen)} ${RESOURCES.find((r) => r.id === raided?.resource)?.nameAr ?? ''} والموقع واقف شوية`
          : `كسر جيشك دفاع ${army.target_name} بس الموقع كان واقف، فمفيش حاجة اتنهبت`
        : won
          ? `${fate ? what : `انتصر جيشك في ${army.target_name}`} (خسرت ${lost(log.attackerBefore, log.attackerAfter)}؛ الباقي ${unitsText(log.attackerAfter)})${fate === 'vassalised' ? '، وبقى تابع ليك' : ''}`
          : `خسر جيشك المعركة في ${army.target_name}${unitTotal(log.attackerAfter) > 0 ? ' وانسحب الباقي' : ' وانمسح'}`,
    url: '/',
  });
  if (defender && fate !== 'liberated' && !isRaid) {
    await enqueuePush(tx, defender.player_id, {
      title: won ? (isCapital ? 'سقطت عاصمتك' : 'خسارة إقليم') : 'صدّيت الهجوم',
      body: won
        ? isCapital
          ? `سقطت عاصمتك أمام ${attacker.name}، وبقيت تابع ليه (${VASSALAGE.tributePct}% من إنتاجك). أقاليمك لسه معاك. اختار جيش في العاصمة واعمل معاينة للثورة`
          : `سقط ${army.target_name} أمام ${attacker.name}`
        : `${army.target_name} صمدت أمام هجوم ${attacker.name} (خسرت ${lost(log.defenderBefore, log.defenderAfter)})`,
      url: '/',
    });
  }
}
