import { liveBattlesFor, type LiveBattleView } from './live.ts';
import {
  RESOURCE_IDS,
  type KingdomResources,
  type ResourceId,
  type ResourceState,
  type BattleLog,
  type TerrainId,
  type AttackGoal,
  type UnitCounts,
  isUnitId,
  populationUsed,
  kingdomUpkeep,
  resourceBreakdown,
  regionExposure,
  unitTotal,
  type Completion,
  type QuestEvidence,
  type QuestId,
  type ResourceAmounts,
  type ResourceBreakdown,
  effectiveSettings,
  graceEndsAt,
  recruitHeadroom,
  type FestivalKind,
  type PopularityView,
  type RationLevel,
  type TaxLevel,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { getFortView, type FortView } from './fortify.ts';
import { loadCity } from './city.ts';
import { getGarrisonView, type GarrisonView } from './garrison.ts';
import type { RegionFieldOrders } from '@mamalik/shared';
import { questEvidence, recentResults } from './guidance.ts';
import { kingdomBonuses, type KingdomBonuses } from './lateGame.ts';
import { peopleEconomy, peopleView } from './popularity.ts';
import { loadStaffing } from './sites.ts';
import type { GoalEffect } from './raids.ts';
import type { BanditLootEffect, SettlementClaim } from '@mamalik/shared';
import { settlementClaims } from './settlements.ts';

export interface PeopleView extends PopularityView {
  tax: TaxLevel;
  ration: RationLevel;
  /** What is really in force now (a harsh setting lapses after the grace). */
  effectiveTax: TaxLevel;
  effectiveRation: RationLevel;
  /** When a harsh setting falls back to normal, or null. */
  graceEndsAt: number | null;
  festival: { kind: FestivalKind; until: number } | null;
  /** Soldiers who can still be trained before too few are left to work. */
  recruitHeadroom: number;
}

export interface KingdomView {
  id: string;
  name: string;
  season: { id: string; name: string; status: string; startsAt: number; endsAt: number };
  capitalRegionId: string | null;
  resources: KingdomResources;
  resourceBreakdown: ResourceBreakdown;
  results: Completion[];
  quests: QuestEvidence;
  /** People, rounded down. Soldiers are part of it. */
  population: number;
  populationCap: number;
  people: PeopleView;
  regions: {
    id: string;
    name: string;
    terrain: TerrainId;
    hasIron: boolean;
    fieldOrders: RegionFieldOrders | null;
    exposed: boolean;
  }[];
  buildings: {
    regionId: string;
    type: string;
    level: number;
    /** Capital production buildings: top-left cell (the default layout when never stored). */
    col: number | null;
    row: number | null;
    /** Standing outside the walls: more output, but a raid can reach it (M5 step 8). */
    outsideWalls: boolean;
    /** 0 sound, 1 damaged, 2 burned (M5 step 8). */
    damage: number;
    repairUntil: number | null;
  }[];
  /** Soldiers trained, marching, stationed or in training orders, as population. */
  militaryPopulation: number;
  settlements: SettlementClaim[];
  armies: {
    id: string;
    status: 'stationed' | 'marching';
    regionId: string | null;
    units: UnitCounts;
    targetRegionId: string | null;
    departsAt: number | null;
    arrivesAt: number | null;
    returning: boolean;
    returnStartFraction: number;
    /** Region ids walked, while marching. */
    path: string[] | null;
  }[];
  training: {
    id: string;
    buildingType: string;
    unit: string;
    count: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    startedAt: number | null;
    completesAt: number | null;
  }[];
  /** Foreign armies marching at one of my regions. Their size is hidden (no watchtower yet). */
  incoming: { armyId: string; fromKingdomName: string; targetRegionId: string; arrivesAt: number }[];
  /** Battles running now that this kingdom may watch (own and pact partners'). */
  liveBattles: LiveBattleView[];
  battles: {
    id: string;
    regionName: string;
    role: 'attacker' | 'defender';
    opponentName: string | null;
    result: 'attacker_won' | 'defender_won';
    captured: boolean;
    outcome: 'captured' | 'vassalised' | 'rebellion' | 'liberated' | null;
    foughtAt: number;
    log: BattleLog;
    /** What the attacker set out to do and what it did (M5 step 8). */
    goal: AttackGoal;
    effect: GoalEffect | BanditLootEffect | null;
  }[];
  fort: FortView;
  /** Road tiles the player drew in the capital (M6 batch B). */
  roads: { col: number; row: number }[];
  garrison: GarrisonView;
  /** Active non-aggression pacts, with the end time (also in the app and the bot status). */
  pacts: {
    id: string;
    withKingdomId: string;
    withName: string;
    endsAt: number;
    durationHours: number;
    /** Set when somebody already gave notice (the pact ends early). */
    noticeBy: string | null;
    /** Set when one side already asked to renew. */
    renewalBy: string | null;
  }[];
  /** Set while this kingdom is somebody's vassal (its capital fell). */
  vassalage: {
    overlordId: string;
    overlordName: string;
    since: number;
    rebellionAt: number | null;
    fightAt: number | null;
  } | null;
  /** Rebels' fury (+30% production and training) ends at this time. */
  furyUntil: number | null;
  /** Nobody can attack this capital before this time. */
  protectedUntil: number | null;
  /** Catch-up (bottom group) and leader status right now: shorter builds, cheaper troops, bounty on you. */
  bonuses: KingdomBonuses;
  vassals: { id: string; name: string }[];
  standingDefence: boolean;
  /** Sieges where I am the besieger or the defender. */
  sieges: {
    id: string;
    regionId: string;
    regionName: string;
    role: 'besieger' | 'defender';
    otherName: string;
    startedAt: number;
    foodOutAt: number;
    famineStartedAt: number | null;
    famineEndsAt: number;
  }[];
  queue: {
    id: string;
    regionId: string;
    type: string;
    targetLevel: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    startedAt: number | null;
    completesAt: number | null;
    col: number | null;
    row: number | null;
  }[];
}

export type KingdomRow = Record<string, unknown> & {
  id: string;
  name: string;
  player_id: string;
  capital_region_id: string | null;
  resources_updated_at: Date;
  population: number;
  population_cap: number;
  season_id: string;
  season_name: string;
  season_status: string;
  starts_at: Date;
  ends_at: Date;
  overlord_kingdom_id: string | null;
  fury_until: Date | null;
  oathbreaker_until: Date | null;
  protected_until: Date | null;
  rebellion_at: Date | null;
  last_active_at: Date | null;
  standing_defence: boolean;
  claimed_quests: QuestId[];
  tribute_rates: Partial<ResourceAmounts>;
};

/** Drops zero entries and anything that is not a known unit. */
export function cleanUnits(units: Record<string, unknown>): UnitCounts {
  const out: Partial<Record<string, number>> = {};
  for (const [id, n] of Object.entries(units)) {
    if (isUnitId(id) && typeof n === 'number' && n > 0) out[id] = n;
  }
  return out;
}

export function resourcesFromRow(row: KingdomRow): KingdomResources {
  const out = {} as Record<ResourceId, ResourceState>;
  const updatedAt = row.resources_updated_at.getTime();
  for (const r of RESOURCE_IDS) {
    out[r] = {
      amount: Number(row[`${r}_amount`]),
      ratePerHour: Number(row[`${r}_rate_per_hour`]),
      cap: Number(row[`${r}_cap`]),
      updatedAt,
    };
  }
  return out;
}

/** A kingdom as its owner sees it. Other players get 404, not 403, so ids reveal nothing. */
export async function getOwnKingdom(
  db: Queryable,
  userId: string,
  kingdomId: string,
  at: number = Date.now(),
): Promise<KingdomView> {
  const [row] = await db.query<KingdomRow>(
    `select k.*, s.name as season_name, s.status as season_status, s.starts_at, s.ends_at
     from kingdoms k join seasons s on s.id = k.season_id
     where k.id = $1 and k.player_id = $2`,
    [kingdomId, userId],
  );
  if (!row) throw new ApiError(404, 'not_found');
  if (!row.capital_region_id) throw new ApiError(409, 'season_not_started');

  const regions = await db.query<{
    id: string;
    name: string;
    terrain: TerrainId;
    has_iron: boolean;
    field_orders: RegionFieldOrders | null;
  }>(
    `select id, name, terrain, has_iron, field_orders from regions where owner_kingdom_id = $1
     order by (id = $2) desc, name`,
    [kingdomId, row.capital_region_id],
  );
  const buildings = await db.query<{
    region_id: string;
    type: string;
    level: number;
    col: number | null;
    row: number | null;
    outside_walls: boolean;
    damage: number;
    repair_until: Date | null;
  }>(
    'select region_id, type, level, col, row, outside_walls, damage, repair_until from buildings where kingdom_id = $1 order by type',
    [kingdomId],
  );

  const queue = await db.query<{
    id: string;
    region_id: string;
    building_type: string;
    target_level: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    started_at: Date | null;
    completes_at: Date | null;
    col: number | null;
    row: number | null;
  }>(
    `select id, region_id, building_type, target_level, status, position, started_at, completes_at, col, row
     from build_queue where kingdom_id = $1 and status in ('queued', 'in_progress')
     order by (status = 'in_progress') desc, completes_at, position`,
    [kingdomId],
  );

  const armyRows = await db.query<{
    id: string;
    status: 'stationed' | 'marching';
    region_id: string | null;
    units: Record<string, number>;
    target_region_id: string | null;
    departs_at: Date | null;
    arrives_at: Date | null;
    is_returning: boolean;
    return_start_fraction: number;
    path: string[] | null;
  }>(
    `select id, status, region_id, units, target_region_id, departs_at, arrives_at, path, is_returning, return_start_fraction
     from armies where kingdom_id = $1 order by status, arrives_at, id`,
    [kingdomId],
  );
  const trainRows = await db.query<{
    id: string;
    building_type: string;
    unit_type: string;
    count: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    started_at: Date | null;
    completes_at: Date | null;
  }>(
    `select id, building_type, unit_type, count, status, position, started_at, completes_at
     from training_queue where kingdom_id = $1 and status in ('queued', 'in_progress')
     order by building_type, (status = 'in_progress') desc, position`,
    [kingdomId],
  );
  const incoming = await db.query<{
    id: string;
    from_name: string;
    target_region_id: string;
    arrives_at: Date;
  }>(
    `select a.id, k.name as from_name, a.target_region_id, a.arrives_at
     from armies a join regions r on r.id = a.target_region_id join kingdoms k on k.id = a.kingdom_id
     join kingdoms holder on holder.id = r.owner_kingdom_id
     where a.status = 'marching' and not a.is_returning and a.kingdom_id <> $1
       and (holder.id = $1 or (holder.capital_region_id = r.id and holder.overlord_kingdom_id = $1))
     order by a.arrives_at, a.id`,
    [kingdomId],
  );
  const battleRows = await db.query<{
    id: string;
    region_name: string;
    attacker_kingdom_id: string;
    attacker_name: string;
    defender_name: string | null;
    result: 'attacker_won' | 'defender_won';
    captured: boolean;
    outcome: KingdomView['battles'][number]['outcome'];
    fought_at: Date;
    log: BattleLog;
    goal: AttackGoal;
    effect: GoalEffect | BanditLootEffect | null;
  }>(
    `select b.id, r.name as region_name, b.attacker_kingdom_id, ak.name as attacker_name, dk.name as defender_name,
            b.result, b.captured, b.outcome, b.fought_at, b.log, b.goal, b.effect
     from battles b join regions r on r.id = b.region_id
       join kingdoms ak on ak.id = b.attacker_kingdom_id left join kingdoms dk on dk.id = b.defender_kingdom_id
     where b.status = 'done' and (b.attacker_kingdom_id = $1 or b.defender_kingdom_id = $1)
     order by b.fought_at desc limit 20`,
    [kingdomId],
  );
  let militaryPopulation = 0;
  // Crews at world sites come out of the headcount like soldiers (M5 step 5).
  const [crews] = await db.query<{ total: string | number | null }>(
    'select sum(workers) as total from site_staffing where kingdom_id = $1',
    [kingdomId],
  );
  militaryPopulation += Number(crews?.total ?? 0);
  for (const a of armyRows) militaryPopulation += populationUsed(cleanUnits(a.units));
  for (const t of trainRows) {
    if (isUnitId(t.unit_type)) militaryPopulation += populationUsed({ [t.unit_type]: t.count });
  }

  const [overlord] = row.overlord_kingdom_id
    ? await db.query<{ id: string; name: string }>('select id, name from kingdoms where id = $1', [
        row.overlord_kingdom_id,
      ])
    : [];
  const [rebellion] = row.rebellion_at
    ? await db.query<{ fires_at: Date }>(
        `select fires_at from scheduled_events where status = 'pending' and type = 'rebellion_fight'
      and payload->>'kingdomId' = $1`,
        [kingdomId],
      )
    : [];
  const vassals = await db.query<{ id: string; name: string; tribute_rates: Partial<ResourceAmounts> }>(
    'select id, name, tribute_rates from kingdoms where overlord_kingdom_id = $1 order by name',
    [kingdomId],
  );
  const siegeRows = await db.query<{
    id: string;
    region_id: string;
    region_name: string;
    besieger_kingdom_id: string;
    other_name: string;
    started_at: Date;
    food_out_at: Date;
    famine_started_at: Date | null;
    famine_ends_at: Date;
  }>(
    `select s.id, s.region_id, r.name as region_name, s.besieger_kingdom_id,
            case when s.besieger_kingdom_id = $1 then dk.name else bk.name end as other_name,
            s.started_at, s.food_out_at, s.famine_started_at, s.famine_ends_at
     from sieges s join regions r on r.id = s.region_id
       join kingdoms bk on bk.id = s.besieger_kingdom_id join kingdoms dk on dk.id = s.defender_kingdom_id
     where s.status = 'active' and (s.besieger_kingdom_id = $1 or s.defender_kingdom_id = $1)
     order by s.started_at`,
    [kingdomId],
  );
  const fort = await getFortView(db, kingdomId);
  const city = await loadCity(db, kingdomId);
  const garrison = await getGarrisonView(db, kingdomId);
  const pactRows = await db.query<{
    id: string;
    other_id: string;
    other_name: string;
    ends_at: Date;
    duration_hours: number;
    notice_by: string | null;
    renewal_by: string | null;
  }>(
    `select t.id, o.id as other_id, o.name as other_name, t.ends_at, t.duration_hours, t.notice_by, t.renewal_by
     from treaties t join kingdoms o on o.id = case when t.proposer_id = $1 then t.recipient_id else t.proposer_id end
     where t.status = 'active' and $1 in (t.proposer_id, t.recipient_id) and t.ends_at is not null
     order by t.ends_at, t.id`,
    [kingdomId],
  );
  const resources = resourcesFromRow(row);
  const borders = await db.query<{ region_id: string; ownerKingdomId: string | null }>(
    `select own.id as region_id, neighbor.owner_kingdom_id as "ownerKingdomId"
     from regions own join region_adjacency e on e.region_a = own.id or e.region_b = own.id
     join regions neighbor on neighbor.id = case when e.region_a = own.id then e.region_b else e.region_a end
     where own.owner_kingdom_id = $1`,
    [kingdomId],
  );
  const economyRegions = regions.map((r) => ({ id: r.id, terrain: r.terrain, hasIron: r.has_iron }));
  const economyBuildings = buildings.map((b) => ({
    regionId: b.region_id,
    type: b.type,
    level: b.level,
    col: b.col,
    row: b.row,
    damage: b.damage,
  }));
  const armies = armyRows.map((a) => ({
    id: a.id,
    status: a.status,
    regionId: a.region_id,
    units: cleanUnits(a.units),
    targetRegionId: a.target_region_id,
    departsAt: a.departs_at?.getTime() ?? null,
    returning: a.is_returning,
    returnStartFraction: a.return_start_fraction,
    arrivesAt: a.arrives_at?.getTime() ?? null,
    path: a.status === 'marching' && Array.isArray(a.path) ? a.path : null,
  }));
  const [quests, results, settlements] = await Promise.all([
    questEvidence(db, kingdomId, row.claimed_quests),
    recentResults(db, kingdomId, economyRegions),
    settlementClaims(db, row.season_id, kingdomId),
  ]);
  const {
    view,
    state: peopleState,
    inputs: peopleInputs,
  } = await peopleView(db, row, at, militaryPopulation);
  const folk = peopleEconomy(peopleState, peopleInputs, at);
  const effective = effectiveSettings(peopleInputs, at);
  const tributeIn = Object.fromEntries(
    RESOURCE_IDS.map((r) => [r, vassals.reduce((sum, v) => sum + (v.tribute_rates[r] ?? 0), 0)]),
  );
  return {
    id: row.id,
    name: row.name,
    season: {
      id: row.season_id,
      name: row.season_name,
      status: row.season_status,
      startsAt: row.starts_at.getTime(),
      endsAt: row.ends_at.getTime(),
    },
    capitalRegionId: row.capital_region_id,
    resources,
    resourceBreakdown: resourceBreakdown({
      resources,
      regions: economyRegions,
      buildings: economyBuildings,
      upkeep: ((u) => ({ ...u, food: u.food + folk.food }))(kingdomUpkeep(economyRegions, armies)),
      folk: { gold: folk.signedGold, food: folk.food },
      sieged: siegeRows.filter((s) => s.besieger_kingdom_id !== kingdomId).map((s) => s.region_id),
      ...(row.capital_region_id
        ? { site: { capitalRegionId: row.capital_region_id, seed: row.id, city } }
        : {}),
      worldSites: { staffing: await loadStaffing(db, kingdomId), at },
      tributeOut: row.tribute_rates,
      tributeIn,
    }),
    quests,
    settlements,
    results,
    population: Math.floor(peopleState.population),
    populationCap: row.population_cap,
    people: {
      ...view,
      tax: peopleInputs.tax,
      ration: peopleInputs.ration,
      effectiveTax: effective.tax,
      effectiveRation: effective.ration,
      graceEndsAt: graceEndsAt(peopleInputs),
      festival: peopleInputs.festival && peopleInputs.festival.until > at ? peopleInputs.festival : null,
      recruitHeadroom: recruitHeadroom(peopleState.population, militaryPopulation),
    },
    regions: regions.map((r) => ({
      id: r.id,
      name: r.name,
      terrain: r.terrain,
      hasIron: r.has_iron,
      fieldOrders: r.field_orders ? { stance: r.field_orders.stance } : null,
      exposed: regionExposure(
        row.id,
        unitTotal(armies.find((a) => a.status === 'stationed' && a.regionId === r.id)?.units ?? {}),
        borders.filter((b) => b.region_id === r.id),
      ).exposed,
    })),
    buildings: buildings.map((b) => ({
      regionId: b.region_id,
      type: b.type,
      level: b.level,
      col: b.col,
      row: b.row,
      outsideWalls: b.outside_walls,
      damage: b.damage,
      repairUntil: b.repair_until ? b.repair_until.getTime() : null,
    })),
    militaryPopulation,
    armies,
    training: trainRows.map((t) => ({
      id: t.id,
      buildingType: t.building_type,
      unit: t.unit_type,
      count: t.count,
      status: t.status,
      position: t.position,
      startedAt: t.started_at?.getTime() ?? null,
      completesAt: t.completes_at?.getTime() ?? null,
    })),
    incoming: incoming.map((i) => ({
      armyId: i.id,
      fromKingdomName: i.from_name,
      targetRegionId: i.target_region_id,
      arrivesAt: i.arrives_at.getTime(),
    })),
    battles: battleRows.map((b) => {
      const mine = b.attacker_kingdom_id === kingdomId;
      return {
        id: b.id,
        regionName: b.region_name,
        role: mine ? ('attacker' as const) : ('defender' as const),
        opponentName: mine ? b.defender_name : b.attacker_name,
        result: b.result,
        captured: b.captured,
        outcome: b.outcome,
        foughtAt: b.fought_at.getTime(),
        log: b.log,
        goal: b.goal,
        effect: b.effect,
      };
    }),
    liveBattles: await liveBattlesFor(db, row.season_id, kingdomId, at),
    fort,
    roads: city.roads ? [...city.roads] : [],
    garrison,
    pacts: pactRows.map((p) => ({
      id: p.id,
      withKingdomId: p.other_id,
      withName: p.other_name,
      endsAt: p.ends_at.getTime(),
      durationHours: p.duration_hours,
      noticeBy: p.notice_by,
      renewalBy: p.renewal_by,
    })),
    vassalage:
      overlord && row.vassal_since
        ? {
            overlordId: overlord.id,
            overlordName: overlord.name,
            since: new Date(row.vassal_since as string | Date).getTime(),
            fightAt: rebellion?.fires_at.getTime() ?? null,
            rebellionAt: row.rebellion_at ? new Date(row.rebellion_at as string | Date).getTime() : null,
          }
        : null,
    furyUntil: row.fury_until ? row.fury_until.getTime() : null,
    protectedUntil: row.protected_until ? row.protected_until.getTime() : null,
    // Everything that has happened so far counts, so no clock is needed here.
    bonuses: await kingdomBonuses(db, String(row.season_id), kingdomId, Date.UTC(9999, 0, 1)),
    standingDefence: row.standing_defence,
    vassals: vassals.map(({ id, name }) => ({ id, name })),
    sieges: siegeRows.map((x) => ({
      id: x.id,
      regionId: x.region_id,
      regionName: x.region_name,
      role: x.besieger_kingdom_id === kingdomId ? ('besieger' as const) : ('defender' as const),
      otherName: x.other_name,
      startedAt: x.started_at.getTime(),
      foodOutAt: x.food_out_at.getTime(),
      famineStartedAt: x.famine_started_at?.getTime() ?? null,
      famineEndsAt: x.famine_ends_at.getTime(),
    })),
    queue: queue.map((q) => ({
      id: q.id,
      regionId: q.region_id,
      type: q.building_type,
      targetLevel: q.target_level,
      status: q.status,
      position: q.position,
      startedAt: q.started_at?.getTime() ?? null,
      completesAt: q.completes_at?.getTime() ?? null,
      col: q.col,
      row: q.row,
    })),
  };
}
