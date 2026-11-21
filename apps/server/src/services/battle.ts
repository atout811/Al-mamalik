import {
  neutralGarrisonAt,
  DEFAULT_REGION_FIELD_ORDERS,
  findRoute,
  marchArrival,
  fieldBattleDefence,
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
  type SiegeLog,
  type TerrainId,
  type UnitCounts,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { addUnits, refreshEconomy } from './army.ts';
import { lockKingdom } from './build.ts';
import { loadGarrison } from './garrison.ts';
import { cleanUnits, type KingdomRow } from './kingdoms.ts';
import { warnExposure } from './exposure.ts';
import { enqueuePush } from './push.ts';
import { endSiege } from './siege.ts';
import { beginVassalage } from './vassal.ts';
import { fieldEntrySide, fortRegions } from './regionField.ts';
import { citadelFell, isLeader, strengthOf } from './lateGame.ts';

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
}

/** Sends survivors of a lost battle back to where they came from. Without a route they disband. */
export async function retreat(
  tx: Queryable,
  kingdom: KingdomRow,
  units: UnitCounts,
  from: string,
  to: string | null,
  at: UtcMillis,
): Promise<void> {
  if (!to || to === from || unitTotal(units) === 0) return;
  const regions = (await fortRegions(tx, kingdom.season_id)).filter(
    (r) => r.id === from || !hostileFort(r, kingdom.id),
  );
  // Edges passing through a removed region must be removed in both directions.
  const allowed = new Set(regions.map((r) => r.id));
  const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [kingdom.season_id],
  );
  const route = findRoute(
    regions,
    edges
      .filter((e) => allowed.has(e.region_a) && allowed.has(e.region_b))
      .map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
    from,
    to,
  );
  if (!route) return;
  const arrivesAt = marchArrival(at, route.hours, units);
  const [army] = await tx.query<{ id: string }>(
    `insert into armies (season_id, kingdom_id, status, units, origin_region_id, target_region_id, path, departs_at, arrives_at)
     values ($1, $2, 'marching', $3::jsonb, $4, $5, $6::jsonb, $7, $8) returning id`,
    [
      kingdom.season_id,
      kingdom.id,
      JSON.stringify(units),
      from,
      to,
      JSON.stringify(route.path),
      iso(at),
      iso(arrivesAt),
    ],
  );
  if (!army) return;
  const [event] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
    [
      kingdom.season_id,
      JSON.stringify({ kingdomId: kingdom.id, armyId: army.id }),
      iso(arrivesAt),
      `army_arrive:${army.id}`,
    ],
  );
  await tx.query('update armies set scheduled_event_id = $2 where id = $1', [army.id, event?.id]);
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
      'select kind, col, row, hp from fortifications where kingdom_id = $1 order by row, col',
      [defender.id],
    );
    return { layout: pieces, garrison: await loadGarrison(tx, defender.id) };
  }
  const [fort] = await tx.query<{ level: number }>(
    `select level from buildings where region_id = $1 and kingdom_id = $2 and type = 'fort'`,
    [regionId, defender.id],
  );
  return fieldBattleDefence(terrain, fort?.level ?? 0, units, orders ?? undefined);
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
    seed: string;
    log: SiegeLog;
    at: UtcMillis;
    /** The attacker beat the #1 kingdom (counts 1.5x). Worked out from the live ranking when not given. */
    vsLeader?: boolean;
  },
): Promise<void> {
  const vsLeader =
    row.vsLeader ??
    (row.result === 'attacker_won' && (await isLeader(tx, row.seasonId, row.defenderId, row.at)));
  await tx.query(
    `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, result, captured, seed, log, fought_at, vs_leader)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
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
  await warnExposure(tx, attacker, regionId, true);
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
    neutral_garrison: Record<string, number>;
    field_orders: RegionFieldOrders | null;
    owner_kingdom_id: string | null;
  }>(
    'select terrain, neutral_garrison, field_orders, owner_kingdom_id from regions where id = $1 for update',
    [regionId],
  );
  if (!region) return;
  const defenderId = region.owner_kingdom_id;
  if (defenderId === attacker.id) {
    await tx.query('delete from armies where id = $1', [army.id]);
    await addUnits(tx, attacker.season_id, attacker.id, regionId, cleanUnits(army.units));
    await refreshEconomy(tx, attacker, at);
    return;
  }
  const defender =
    warnedDefender?.id === defenderId
      ? warnedDefender
      : defenderId
        ? await lockKingdom(tx, defenderId)
        : undefined;
  if (defenderId && defenderId === attacker.overlord_kingdom_id) {
    await tx.query('delete from armies where id = $1', [army.id]);
    await retreat(tx, attacker, cleanUnits(army.units), regionId, army.origin_region_id, at);
    await refreshEconomy(tx, attacker, at);
    return;
  }

  // A vassal's capital cannot be attacked, and a freshly fallen one is protected: the army turns back.
  if (defender && defender.capital_region_id === regionId) {
    const until = defender.protected_until?.getTime() ?? 0;
    if (defender.overlord_kingdom_id || until > at) {
      await tx.query('delete from armies where id = $1', [army.id]);
      await retreat(tx, attacker, cleanUnits(army.units), regionId, army.origin_region_id, at);
      await enqueuePush(tx, attacker.player_id, {
        title: 'رجع الجيش',
        body: `عاصمة ${defender.name} محمية دلوقتي، فرجع جيشك من غير قتال`,
        url: '/',
      });
      return;
    }
  }

  const [lastBanditFight] = defenderId
    ? []
    : await tx.query<{ at: Date | null }>(
        'select max(fought_at) as at from battles where region_id = $1 and defender_kingdom_id is null',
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
    ),
    defender,
    region.field_orders,
  );
  // Ranking before this fight changes anything: beating the #1 kingdom earns the 1.5x bounty.
  const vsLeader = await isLeader(tx, attacker.season_id, defenderId, at);
  const attackerStrength = await strengthOf(tx, attacker.id);
  const defenderStrength = await strengthOf(tx, defenderId);
  const plan = def.field
    ? {
        ...army.plan,
        side:
          army.entrySide ??
          (await fieldEntrySide(tx, army.previousRegionId ?? army.origin_region_id, regionId)),
      }
    : (army.plan ?? {});
  const seed = `battle:${army.id}`;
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
  const won = result === 'attacker_won';
  const isCapital = !!defender && defender.capital_region_id === regionId;

  await tx.query('delete from armies where id = $1', [army.id]);

  // Defender side: survivors stay, or the stationed army / bandit garrison is gone.
  if (defender) {
    if (won || unitTotal(log.defenderAfter) === 0)
      await tx.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
        defender.id,
        regionId,
      ]);
    else
      await tx.query(
        `update armies set units = $3::jsonb where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
        [defender.id, regionId, JSON.stringify(log.defenderAfter)],
      );
    if (log.ending === 'defender_retreat')
      await retreat(tx, defender, log.defenderAfter, regionId, defender.capital_region_id, at);
  } else {
    await tx.query('update regions set neutral_garrison = $2::jsonb where id = $1', [
      regionId,
      JSON.stringify(log.defenderAfter),
    ]);
  }

  let fate: 'captured' | 'vassalised' | null = null;
  if (won) {
    await addUnits(tx, attacker.season_id, attacker.id, regionId, log.attackerAfter);
    fate = await takeRegion(tx, attacker, defender, regionId, at);
  } else {
    await retreat(tx, attacker, log.attackerAfter, regionId, army.origin_region_id, at);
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

  await storeBattle(tx, {
    seasonId: attacker.season_id,
    regionId,
    attackerId: attacker.id,
    defenderId: defender?.id ?? null,
    result,
    captured: won,
    seed,
    log,
    at,
    vsLeader: won && vsLeader,
  });

  await refreshEconomy(tx, attacker, at);
  if (defender) await refreshEconomy(tx, defender, at);

  const lost = (before: UnitCounts, after: UnitCounts) => unitTotal(before) - unitTotal(after);
  const what = fate === 'vassalised' ? `سقطت عاصمة ${defender?.name ?? ''}` : `احتلّ جيشك ${army.target_name}`;
  await enqueuePush(tx, attacker.player_id, {
    title: won ? 'نصر!' : 'هزيمة',
    body: won
      ? `${fate ? what : `انتصر جيشك في ${army.target_name}`} (خسرت ${lost(log.attackerBefore, log.attackerAfter)}؛ الباقي ${unitsText(log.attackerAfter)})${fate === 'vassalised' ? '، وبقى تابع ليك' : ''}`
      : `خسر جيشك المعركة في ${army.target_name}${unitTotal(log.attackerAfter) > 0 ? ' وانسحب الباقي' : ' وانمسح'}`,
    url: '/',
  });
  if (defender) {
    await enqueuePush(tx, defender.player_id, {
      title: won ? (isCapital ? 'سقطت عاصمتك' : 'خسارة إقليم') : 'صدّيت الهجوم',
      body: won
        ? isCapital
          ? `سقطت عاصمتك أمام ${attacker.name}، وبقيت تابع ليه (20% من إنتاجك). تقدر تعلن الثورة`
          : `سقط ${army.target_name} أمام ${attacker.name}`
        : `${army.target_name} صمدت أمام هجوم ${attacker.name} (خسرت ${lost(log.defenderBefore, log.defenderAfter)})`,
      url: '/',
    });
  }
}
