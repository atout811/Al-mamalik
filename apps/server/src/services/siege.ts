import {
  applyFamine,
  fieldBattleDefence,
  isTruce,
  planStarvation,
  regionDefence,
  settle,
  simulateBattleV2,
  SIEGE,
  STARVATION,
  unitTotal,
  type ApproachSide,
  type SiegeLog,
  type TerrainId,
  type UnitCounts,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { refreshEconomy, stationArmy } from './army.ts';
import { resolveBattle, retreat, storeBattle, takeRegion, unitsText, type ArrivingArmy } from './battle.ts';
import { lockKingdom } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits, resourcesFromRow, type KingdomRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';
import { fieldEntrySide } from './regionField.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export type SiegeEndStatus = 'surrendered' | 'assaulted' | 'broken' | 'lifted';

interface SiegeRow {
  id: string;
  season_id: string;
  region_id: string;
  besieger_kingdom_id: string;
  defender_kingdom_id: string;
  origin_region_id: string | null;
  entry_side: ApproachSide | null;
  status: string;
  famine_event_id: number | null;
  surrender_event_id: number | null;
}

const SIEGE_COLUMNS =
  'id, season_id, region_id, besieger_kingdom_id, defender_kingdom_id, origin_region_id, entry_side, status, famine_event_id, surrender_event_id';

async function stationedUnits(tx: Queryable, kingdomId: string, regionId: string): Promise<UnitCounts> {
  const [row] = await tx.query<{ units: Record<string, number> }>(
    `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
    [kingdomId, regionId],
  );
  return cleanUnits(row?.units ?? {});
}

async function setStationed(
  tx: Queryable,
  kingdomId: string,
  regionId: string,
  units: UnitCounts,
): Promise<void> {
  if (unitTotal(units) === 0)
    await tx.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
      kingdomId,
      regionId,
    ]);
  else
    await tx.query(
      `update armies set units = $3::jsonb where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
      [kingdomId, regionId, JSON.stringify(units)],
    );
}

/** Closes a siege, cancels its pending events and gives the defender its food production back. */
export async function endSiege(
  tx: Queryable,
  siegeId: string,
  status: SiegeEndStatus,
  at: UtcMillis,
): Promise<void> {
  const [siege] = await tx.query<SiegeRow>(`select ${SIEGE_COLUMNS} from sieges where id = $1 for update`, [
    siegeId,
  ]);
  if (!siege || siege.status !== 'active') return;
  await tx.query('update sieges set status = $2, ended_at = $3 where id = $1', [siegeId, status, iso(at)]);
  await tx.query(
    `update scheduled_events set status = 'cancelled' where status = 'pending' and id = any($1::bigint[])`,
    [[siege.famine_event_id, siege.surrender_event_id].filter((x) => x !== null)],
  );
  const defender = await lockKingdom(tx, siege.defender_kingdom_id);
  if (defender) await refreshEconomy(tx, defender, at);
}

async function scheduleEvent(
  tx: Queryable,
  seasonId: string,
  type: string,
  payload: object,
  firesAt: UtcMillis,
  key: string,
): Promise<number> {
  const [event] = await tx.query<{ id: number }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3::jsonb, $4, $5) returning id`,
    [seasonId, type, JSON.stringify(payload), iso(firesAt), key],
  );
  if (!event) throw new Error('event insert returned nothing');
  return event.id;
}

/**
 * A siege army reached a foreign region: it settles in, the region's food is cut, and two events are booked:
 * the famine (food runs out) and the surrender (famine ends). Returns false when the arrival must be a normal
 * battle instead (someone else already besieges the region).
 */
export async function startSiege(
  tx: Queryable,
  attacker: KingdomRow,
  army: ArrivingArmy,
  at: UtcMillis,
): Promise<boolean> {
  const regionId = army.target_region_id;
  const defender = army.owner_kingdom_id ? await lockKingdom(tx, army.owner_kingdom_id) : undefined;
  if (!defender) return false;
  if (defender.id === attacker.overlord_kingdom_id) return false;
  // A fallen capital belongs to its overlord's vassal list; it cannot be besieged by someone else.
  if (defender.overlord_kingdom_id === attacker.id) return false;
  if (
    defender.capital_region_id === regionId &&
    (defender.overlord_kingdom_id || (defender.protected_until?.getTime() ?? 0) > at)
  )
    return false;

  const [existing] = await tx.query<SiegeRow>(
    `select ${SIEGE_COLUMNS} from sieges where region_id = $1 and status = 'active'`,
    [regionId],
  );
  if (existing) {
    if (existing.besieger_kingdom_id !== attacker.id) return false;
    await stationArmy(tx, attacker, army.id, regionId, cleanUnits(army.units));
    await refreshEconomy(tx, attacker, at);
    return true;
  }

  const garrison = await stationedUnits(tx, defender.id, regionId);
  const plan = planStarvation({
    foodStock: settle(resourcesFromRow(defender).food, at).amount,
    garrison,
    startedAt: at,
  });
  const [siege] = await tx.query<{ id: string }>(
    `insert into sieges (season_id, region_id, besieger_kingdom_id, defender_kingdom_id, origin_region_id, started_at, food_out_at, famine_ends_at, entry_side)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [
      attacker.season_id,
      regionId,
      attacker.id,
      defender.id,
      army.origin_region_id,
      iso(at),
      iso(plan.foodOutAt),
      iso(plan.famineEndsAt),
      defender.capital_region_id === regionId
        ? null
        : await fieldEntrySide(tx, army.previousRegionId ?? army.origin_region_id, regionId),
    ],
  );
  if (!siege) throw new Error('siege insert returned nothing');
  const payload = { kingdomId: defender.id, siegeId: siege.id };
  const famineEvent = await scheduleEvent(
    tx,
    attacker.season_id,
    'siege_famine',
    payload,
    plan.foodOutAt,
    `siege_famine:${siege.id}`,
  );
  const surrenderEvent = await scheduleEvent(
    tx,
    attacker.season_id,
    'siege_surrender',
    payload,
    plan.famineEndsAt,
    `siege_surrender:${siege.id}`,
  );
  await tx.query('update sieges set famine_event_id = $2, surrender_event_id = $3 where id = $1', [
    siege.id,
    famineEvent,
    surrenderEvent,
  ]);

  await stationArmy(tx, attacker, army.id, regionId, cleanUnits(army.units));
  await refreshEconomy(tx, defender, at); // food from this region stops now
  await refreshEconomy(tx, attacker, at);

  await enqueuePush(tx, attacker.player_id, {
    title: 'بدأ الحصار',
    body: `جيشك حاصر ${army.target_name}. الأكل هيخلص بعد حوالي ${plan.hoursToFamine} ساعة`,
    url: '/',
  });
  await enqueuePush(tx, defender.player_id, {
    title: 'حصار!',
    body: `${attacker.name} حاصر ${army.target_name}. الأكل هيخلص بعد حوالي ${plan.hoursToFamine} ساعة. اكسر الحصار بجيشك`,
    url: '/',
  });
  return true;
}

/** Event: the besieged region's food ran out. The garrison shrinks (hunger, desertion) and the famine starts. */
export async function siegeFamine(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const [siege] = await tx.query<SiegeRow>(`select ${SIEGE_COLUMNS} from sieges where id = $1 for update`, [
    String(payload['siegeId']),
  ]);
  if (!siege || siege.status !== 'active') return;
  const defender = await lockKingdom(tx, siege.defender_kingdom_id);
  const besieger = await lockKingdom(tx, siege.besieger_kingdom_id);
  if (!defender || !besieger) return;
  await tx.query('update sieges set famine_started_at = $2 where id = $1', [siege.id, iso(firesAt)]);
  const before = await stationedUnits(tx, defender.id, siege.region_id);
  await setStationed(tx, defender.id, siege.region_id, applyFamine(before, STARVATION.famineLossPct));
  const [region] = await tx.query<{ name: string }>('select name from regions where id = $1', [
    siege.region_id,
  ]);
  await enqueuePush(tx, defender.player_id, {
    title: 'مجاعة!',
    body: `الأكل خلص في ${region?.name ?? ''} وجنودك بيضعفوا. هتستسلم بعد ${STARVATION.famineHours} ساعة لو الحصار ما اتكسرش`,
    url: '/',
  });
  await enqueuePush(tx, besieger.player_id, {
    title: 'المجاعة بدأت',
    body: `الأكل خلص عند العدو في ${region?.name ?? ''}. الاستسلام بعد ${STARVATION.famineHours} ساعة، أو اقتحم دلوقتي`,
    url: '/',
  });
}

/** The v2 log of a surrender: no fighting, just the ending, so reports, replays and share links still work. */
function surrenderLog(terrain: TerrainId, attacker: UnitCounts, defender: UnitCounts): SiegeLog {
  return {
    version: 2,
    ticks: SIEGE.ticks,
    terrain,
    margin: SIEGE.margin,
    side: 'S',
    squads: [],
    attackerBefore: attacker,
    defenderBefore: defender,
    attackerAfter: attacker,
    defenderAfter: {},
    events: [{ t: 0, type: 'end', outcome: 'attacker_won', ending: 'surrender' }],
    structures: [],
    outcome: 'attacker_won',
    ending: 'surrender',
    endTick: 0,
  };
}

/** Event: the famine ended and nobody broke the siege. The defender surrenders and the region falls. */
export async function siegeSurrender(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const [siege] = await tx.query<SiegeRow>(`select ${SIEGE_COLUMNS} from sieges where id = $1 for update`, [
    String(payload['siegeId']),
  ]);
  if (!siege || siege.status !== 'active') return;
  const besieger = await lockKingdom(tx, siege.besieger_kingdom_id);
  const defender = await lockKingdom(tx, siege.defender_kingdom_id);
  if (!besieger || !defender) return;
  if (
    defender.overlord_kingdom_id === besieger.id ||
    (defender.capital_region_id === siege.region_id &&
      (defender.overlord_kingdom_id || (defender.protected_until?.getTime() ?? 0) > firesAt))
  ) {
    await endSiege(tx, siege.id, 'lifted', firesAt);
    return;
  }
  const [region] = await tx.query<{ terrain: TerrainId; name: string }>(
    'select terrain, name from regions where id = $1 for update',
    [siege.region_id],
  );
  const army = await stationedUnits(tx, besieger.id, siege.region_id);
  if (!region || unitTotal(army) === 0) {
    await endSiege(tx, siege.id, 'lifted', firesAt);
    return;
  }
  const defenders = await stationedUnits(tx, defender.id, siege.region_id);
  await setStationed(tx, defender.id, siege.region_id, {});
  const fate = await takeRegion(tx, besieger, defender, siege.region_id, firesAt);
  await tx.query('update sieges set famine_started_at = coalesce(famine_started_at, $2) where id = $1', [
    siege.id,
    iso(firesAt),
  ]);
  await endSiege(tx, siege.id, 'surrendered', firesAt);
  await storeBattle(tx, {
    seasonId: siege.season_id,
    regionId: siege.region_id,
    attackerId: besieger.id,
    defenderId: defender.id,
    result: 'attacker_won',
    captured: true,
    outcome: fate,
    goal: 'siege',
    seed: `surrender:${siege.id}`,
    log: surrenderLog(region.terrain, army, defenders),
    at: firesAt,
  });
  await refreshEconomy(tx, besieger, firesAt);
  await refreshEconomy(tx, defender, firesAt);
  await enqueuePush(tx, besieger.player_id, {
    title: 'استسلموا',
    body:
      fate === 'vassalised'
        ? `${defender.name} استسلم بعد المجاعة وبقى تابع ليك`
        : `${region.name} استسلمت بعد المجاعة وبقت بتاعتك`,
    url: '/',
  });
  await enqueuePush(tx, defender.player_id, {
    title: fate === 'vassalised' ? 'سقطت عاصمتك' : 'خسارة إقليم',
    body:
      fate === 'vassalised'
        ? `استسلمت بعد الحصار والمجاعة وبقيت تابع لـ ${besieger.name}. تقدر تعلن الثورة`
        : `استسلم ${region.name} لـ ${besieger.name} بعد الحصار`,
    url: '/',
  });
}

/**
 * The defender's own army reached its besieged region: it fights the besiegers in the open (no walls).
 * A win breaks the siege and the besiegers march home; a loss costs the relief army and the siege goes on.
 * ⚠ Allies cannot relieve yet: treaties are a later step.
 */
export async function relieveSiege(
  tx: Queryable,
  defender: KingdomRow,
  army: ArrivingArmy,
  siegeId: string,
  at: UtcMillis,
): Promise<void> {
  const [siege] = await tx.query<SiegeRow>(`select ${SIEGE_COLUMNS} from sieges where id = $1 for update`, [
    siegeId,
  ]);
  if (!siege || siege.status !== 'active') return;
  const besieger = await lockKingdom(tx, siege.besieger_kingdom_id);
  const [region] = await tx.query<{ terrain: TerrainId; name: string }>(
    'select terrain, name from regions where id = $1',
    [siege.region_id],
  );
  if (!besieger || !region) return;
  const siegers = await stationedUnits(tx, besieger.id, siege.region_id);
  const relief = cleanUnits(army.units);

  const field =
    defender.capital_region_id === siege.region_id ? null : fieldBattleDefence(region.terrain, 0, siegers);
  const def = field ?? regionDefence({ fortLevel: 0, terrain: region.terrain, stationed: siegers });
  const plan = field
    ? { side: await fieldEntrySide(tx, army.previousRegionId ?? army.origin_region_id, siege.region_id) }
    : {};
  const seed = `relief:${army.id}`;
  const { result, log } = simulateBattleV2(
    relief,
    plan,
    def.layout,
    def.garrison,
    { terrain: region.terrain, ...(field ? { field: field.field } : {}) },
    seed,
  );
  const won = result === 'attacker_won';
  await stationArmy(tx, defender, army.id, siege.region_id, log.attackerAfter);
  await setStationed(tx, besieger.id, siege.region_id, won ? {} : log.defenderAfter);
  if (won) {
    await retreat(tx, besieger, log.defenderAfter, siege.region_id, siege.origin_region_id, at);
    await endSiege(tx, siege.id, 'broken', at);
  }
  await storeBattle(tx, {
    seasonId: siege.season_id,
    regionId: siege.region_id,
    attackerId: defender.id,
    defenderId: besieger.id,
    result,
    captured: false,
    seed,
    log,
    at,
  });
  await refreshEconomy(tx, defender, at);
  await refreshEconomy(tx, besieger, at);
  await enqueuePush(tx, defender.player_id, {
    title: won ? 'انكسر الحصار' : 'فشلت فك الحصار',
    body: won
      ? `جيشك كسر حصار ${region.name} (الباقي ${unitsText(log.attackerAfter)})`
      : `جيشك خسر قدام حصار ${region.name}`,
    url: '/',
  });
  await enqueuePush(tx, besieger.player_id, {
    title: won ? 'الحصار انكسر' : 'صدّيت قوة إنقاذ',
    body: won ? `حصارك لـ ${region.name} اتكسر وجيشك انسحب` : `هزمت جيش فك الحصار في ${region.name}`,
    url: '/',
  });
}

/** The besieger orders the assault now: the besieging army storms the region with sim v2 (famine weakness already applied). */
export async function assaultSiege(
  db: Db,
  input: { userId: string; kingdomId: string; siegeId: string; now: UtcMillis },
): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now) {
      throw new ApiError(409, 'season_closed');
    }
    const [siege] = await tx.query<SiegeRow>(
      `select ${SIEGE_COLUMNS} from sieges where id = $1 and besieger_kingdom_id = $2 and status = 'active'`,
      [input.siegeId, kingdom.id],
    );
    if (!siege) throw new ApiError(404, 'siege_not_found');
    if (isTruce(input.now)) throw new ApiError(409, 'truce_hours');
    const [army] = await tx.query<{ id: string; units: Record<string, number> }>(
      "select id, units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'",
      [kingdom.id, siege.region_id],
    );
    const units = cleanUnits(army?.units ?? {});
    if (!army || unitTotal(units) === 0) throw new ApiError(409, 'no_army');
    const [region] = await tx.query<{ name: string }>('select name from regions where id = $1', [
      siege.region_id,
    ]);
    await resolveBattle(
      tx,
      kingdom,
      {
        id: army.id,
        units,
        origin_region_id: siege.origin_region_id,
        target_region_id: siege.region_id,
        target_name: region?.name ?? '',
        owner_kingdom_id: siege.defender_kingdom_id,
        entrySide: siege.entry_side,
        goal: 'siege',
      },
      input.now,
    );
  });
}
