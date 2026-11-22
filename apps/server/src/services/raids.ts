/**
 * Attack goals, damage and repair (M5 step 8). The sim is untouched: a goal only decides what a won fight does
 * at `battle_end`. Every effect writes state (never a loop), so it is safe to retry and keeps working offline.
 */
import {
  BURN,
  burnLevel,
  damageLevel,
  exposedBuildings,
  fortRepairQuote,
  FORTS,
  PLUNDER,
  generateSites,
  isPlacedType,
  plunderEffect,
  repairQuote,
  RESOURCES,
  RESOURCE_IDS,
  type AttackGoal,
  type RepairCommand,
  type ResourceAmounts,
  type ResourceCost,
  type ResourceId,
  type SiegeLog,
  type TerrainId,
  type UtcMillis,
  MS_PER_HOUR,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockKingdom } from './build.ts';
import { processDueEvents } from './events.ts';
import { refreshEconomy } from './army.ts';
import { enqueuePush } from './push.ts';
import { changeStock, requireStock, settledStock } from './politicsSupport.ts';
import { kingdomBonuses } from './lateGame.ts';
import type { KingdomRow } from './kingdoms.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export type GoalEffect =
  | { goal: 'plunder'; taken: Partial<Record<ResourceId, number>>; total: number }
  | {
      goal: 'burn';
      kind: 'building' | 'site';
      target: string;
      level: number;
      /** Something stood in the way, e.g. the target was already gone. */
      nothing?: true;
    };

/** What a burn can hit in a capital: production buildings outside the walls that are not already burned. */
export async function burnableBuildings(
  db: Queryable,
  kingdomId: string,
  regionId: string,
): Promise<{ type: string; damage: number }[]> {
  const rows = await db.query<{ type: string; damage: number; outside_walls: boolean }>(
    'select type, damage, outside_walls from buildings where kingdom_id = $1 and region_id = $2',
    [kingdomId, regionId],
  );
  return exposedBuildings(
    rows.map((r) => ({ type: r.type, damage: r.damage, outsideWalls: r.outside_walls })),
  )
    .filter((b) => b.damage < 2)
    .map((b) => ({ type: b.type, damage: b.damage }));
}

/** The defender row lock serializes competing plunders at battle end. */
async function capitalStoresProtected(db: Queryable, regionId: string, ownerId: string, at: UtcMillis) {
  const [recent] = await db.query(
    `select 1 from battles where region_id = $1 and defender_kingdom_id = $2
       and status = 'done' and goal = 'plunder' and (effect->>'total')::int > 0
       and fought_at > $3 and fought_at <= $4 limit 1`,
    [regionId, ownerId, iso(at - PLUNDER.capitalProtectionHours * MS_PER_HOUR), iso(at)],
  );
  return !!recent;
}

/** Refuses a march whose goal cannot work on this target. Throws an ApiError. */
export async function checkGoal(
  tx: Queryable,
  input: {
    goal: AttackGoal;
    burnTarget: string | undefined;
    target: { id: string; terrain: TerrainId; has_iron: boolean; owner_kingdom_id: string | null };
    targetIsCapital: boolean;
    foreign: boolean;
    blocked: boolean;
    now: UtcMillis;
  },
): Promise<void> {
  const { goal, target } = input;
  if (goal === 'capture' || goal === 'siege') return;
  if (!input.foreign || input.blocked) throw new ApiError(409, 'goal_not_foreign');
  if (goal === 'plunder') {
    if (
      input.targetIsCapital &&
      target.owner_kingdom_id &&
      (await capitalStoresProtected(tx, target.id, target.owner_kingdom_id, input.now))
    )
      throw new ApiError(409, 'plunder_protected');
    return;
  }
  if (!input.burnTarget) throw new ApiError(400, 'bad_request');
  if (input.targetIsCapital) {
    if (!isPlacedType(input.burnTarget) || !target.owner_kingdom_id)
      throw new ApiError(409, 'burn_no_target');
    const list = await burnableBuildings(tx, target.owner_kingdom_id, target.id);
    if (!list.some((b) => b.type === input.burnTarget)) throw new ApiError(409, 'burn_no_target');
    return;
  }
  const site = generateSites(target.id, target.terrain, target.has_iron, false).find(
    (s) => s.key === input.burnTarget,
  );
  if (!site) throw new ApiError(409, 'burn_no_target');
  const [staff] = await tx.query<{ workers: number; damage: number }>(
    'select workers, damage from site_staffing where region_id = $1 and site_key = $2',
    [target.id, input.burnTarget],
  );
  if (!staff || staff.workers <= 0) throw new ApiError(409, 'burn_no_target');
  if (staff.damage >= 2) throw new ApiError(409, 'burn_already_burned');
}

const roomOf = (stock: ReturnType<typeof settledStock>): ResourceAmounts => {
  const out = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) out[r] = Math.max(0, stock.resources[r].cap - stock.amounts[r]);
  return out;
};

const ratesOf = (stock: ReturnType<typeof settledStock>): ResourceAmounts => {
  const out = {} as Record<ResourceId, number>;
  for (const r of RESOURCE_IDS) out[r] = stock.resources[r].ratePerHour;
  return out;
};

export interface GoalPreview {
  goal: AttackGoal;
  plunder?: { taken: Partial<Record<ResourceId, number>>; total: number };
  burn?: { target: string; kind: 'building' | 'site'; targets: string[] };
  blocked: string | null;
}

/** The expected effect of a goal for the march preview (never throws). */
export async function previewGoal(
  db: Queryable,
  input: {
    goal: AttackGoal;
    burnTarget: string | undefined;
    ownerId: string | null;
    regionId: string;
    isCapital: boolean;
    legacySiege?: boolean;
    troops: number;
    now: UtcMillis;
    attacker: KingdomRow | undefined;
  },
): Promise<GoalPreview> {
  const { goal } = input;
  if (goal === 'capture') return { goal, blocked: null };
  if (goal === 'siege')
    return {
      goal,
      blocked: input.ownerId && (input.isCapital || input.legacySiege) ? null : 'siege_not_foreign',
    };
  if (!input.ownerId) return { goal, blocked: 'goal_not_foreign' };
  if (goal === 'plunder') {
    const [ownerRow] = await db.query<KingdomRow>('select * from kingdoms where id = $1', [input.ownerId]);
    if (!ownerRow) return { goal, blocked: 'goal_not_foreign' };
    if (input.isCapital && (await capitalStoresProtected(db, input.regionId, ownerRow.id, input.now)))
      return { goal, blocked: 'plunder_protected' };
    const stock = settledStock(ownerRow, input.now);
    if (!input.attacker) return { goal, blocked: 'goal_not_foreign' };
    const effect = plunderEffect({
      ownerStock: stock.amounts,
      ownerRates: ratesOf(stock),
      attackerRoom: roomOf(settledStock(input.attacker, input.now)),
      survivors: input.troops,
      isCapital: input.isCapital,
    });
    return { goal, plunder: effect, blocked: null };
  }
  if (input.isCapital) {
    const list = await burnableBuildings(db, input.ownerId, input.regionId);
    return {
      goal,
      burn: {
        target: input.burnTarget ?? list[0]?.type ?? '',
        kind: 'building',
        targets: list.map((b) => b.type),
      },
      blocked:
        !list.length || (input.burnTarget && !list.some((b) => b.type === input.burnTarget))
          ? 'burn_no_target'
          : null,
    };
  }
  const rows = await db.query<{ site_key: string; damage: number; workers: number }>(
    'select site_key, damage, workers from site_staffing where region_id = $1',
    [input.regionId],
  );
  const targets = rows
    .filter((r) => r.workers > 0 && r.damage < 2)
    .map((r) => r.site_key)
    .sort();
  return {
    goal,
    burn: { target: input.burnTarget ?? targets[0] ?? '', kind: 'site', targets },
    blocked:
      !targets.length || (input.burnTarget && !targets.includes(input.burnTarget)) ? 'burn_no_target' : null,
  };
}

/**
 * The goal's effect, after the attacker won the fight at a foreign region. finishBattle runs it once (the battle
 * row leaves `running` in the same transaction). Returns what happened, for the report.
 */
export async function applyGoal(
  tx: Queryable,
  input: {
    goal: AttackGoal;
    burnTarget: string | undefined;
    attacker: KingdomRow;
    owner: KingdomRow;
    regionId: string;
    isCapital: boolean;
    survivors: number;
    sent: number;
    at: UtcMillis;
  },
): Promise<GoalEffect | null> {
  const { attacker, owner, at } = input;
  if (input.goal === 'plunder') {
    const ownerFresh = (await lockKingdom(tx, owner.id)) ?? owner;
    if (input.isCapital && (await capitalStoresProtected(tx, input.regionId, owner.id, at)))
      return { goal: 'plunder', taken: {}, total: 0 };
    const ownerStock = settledStock(ownerFresh, at);
    const attackerFresh = (await lockKingdom(tx, attacker.id)) ?? attacker;
    const effect = plunderEffect({
      ownerStock: ownerStock.amounts,
      ownerRates: ratesOf(ownerStock),
      attackerRoom: roomOf(settledStock(attackerFresh, at)),
      survivors: input.survivors,
      isCapital: input.isCapital,
    });
    if (effect.total > 0) {
      const minus: Partial<Record<ResourceId, number>> = {};
      for (const [r, n] of Object.entries(effect.taken) as [ResourceId, number][]) minus[r] = -n;
      await changeStock(tx, ownerFresh, ownerStock, minus);
      const fresh = (await lockKingdom(tx, attacker.id)) ?? attackerFresh;
      await changeStock(tx, fresh, settledStock(fresh, at), effect.taken);
    }
    const list = (Object.entries(effect.taken) as [ResourceId, number][])
      .map(([r, n]) => `${n} ${RESOURCES.find((x) => x.id === r)?.nameAr ?? r}`)
      .join('، ');
    await enqueuePush(tx, owner.player_id, {
      title: 'اتنهبت',
      body:
        effect.total > 0
          ? `${attacker.name} نهب مخازنك وخد ${list}. الباقي لسه معاك.`
          : `${attacker.name} كسر دفاعك بس مفيش حاجة تتاخد.`,
      url: '/',
    });
    return { goal: 'plunder', taken: effect.taken, total: effect.total };
  }
  if (input.goal !== 'burn' || !input.burnTarget) return null;
  const level = burnLevel(input.survivors, input.sent);
  if (input.isCapital) {
    const [b] = await tx.query<{ damage: number; outside_walls: boolean }>(
      'select damage, outside_walls from buildings where kingdom_id = $1 and region_id = $2 and type = $3 for update',
      [owner.id, input.regionId, input.burnTarget],
    );
    if (!b || !b.outside_walls || b.damage >= 2)
      return { goal: 'burn', kind: 'building', target: input.burnTarget, level: 0, nothing: true };
    const next = Math.max(damageLevel(b.damage), level);
    await tx.query(
      'update buildings set damage = $4, repair_until = null where kingdom_id = $1 and region_id = $2 and type = $3',
      [owner.id, input.regionId, input.burnTarget, next],
    );
    await enqueuePush(tx, owner.player_id, {
      title: 'حريق',
      body: `${attacker.name} ${next >= 2 ? 'حرق' : 'ضرب'} مبنى برّه السور عندك. صلّحه من العاصمة.`,
      url: '/',
    });
    return { goal: 'burn', kind: 'building', target: input.burnTarget, level: next };
  }
  const [staff] = await tx.query<{ damage: number; workers: number }>(
    'select damage, workers from site_staffing where region_id = $1 and site_key = $2 and kingdom_id = $3 for update',
    [input.regionId, input.burnTarget, owner.id],
  );
  if (!staff || staff.workers <= 0 || staff.damage >= 2)
    return { goal: 'burn', kind: 'site', target: input.burnTarget, level: 0, nothing: true };
  const next = Math.max(damageLevel(staff.damage), level);
  const idleUntil = at + BURN.siteIdleHours * MS_PER_HOUR;
  await tx.query(
    `update site_staffing set damage = $3, repair_until = null, idle_until = $4, raided_at = $5
     where region_id = $1 and site_key = $2`,
    [input.regionId, input.burnTarget, next, iso(idleUntil), iso(at)],
  );
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'economy_rebalance', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
    [
      owner.season_id,
      JSON.stringify({ kingdomId: owner.id }),
      iso(idleUntil),
      `site_resume:${input.regionId}:${input.burnTarget}:${iso(idleUntil)}`,
    ],
  );
  await enqueuePush(tx, owner.player_id, {
    title: 'حريق في موقعك',
    body: `${attacker.name} ${next >= 2 ? 'حرق' : 'ضرب'} موقع عندك. هيرجع يشتغل بجزء من طاقته لحد ما تصلّحه.`,
    url: '/',
  });
  return { goal: 'burn', kind: 'site', target: input.burnTarget, level: next };
}

/** A siege leaves walls, gates and towers as damaged as the log says. They stay so until repaired. */
export async function persistSiegeDamage(tx: Queryable, kingdomId: string, log: SiegeLog): Promise<void> {
  for (const s of log.structures) {
    if (s.damageTaken <= 0) continue;
    await tx.query(
      `update fortifications set hp = least(hp, $4), repair_until = null
       where kingdom_id = $1 and col = $2 and row = $3 and kind = $5 and hp > $4`,
      [kingdomId, s.col, s.row, Math.max(0, Math.floor(s.hp)), s.kind],
    );
  }
}

// ----- repair ------------------------------------------------------------------------------------

type RepairTarget = RepairCommand;

export interface RepairInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly target: RepairTarget;
  readonly now: UtcMillis;
}

export async function startRepair(
  db: Db,
  input: RepairInput,
): Promise<{ cost: ResourceCost; finishesAt: number }> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  return db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    const bottom = (await kingdomBonuses(tx, kingdom.season_id, kingdom.id, input.now)).catchUp;
    const t = input.target;
    let quote;
    let key: string;
    if (t.kind === 'building') {
      const [b] = await tx.query<{ damage: number; repair_until: Date | null; region_id: string }>(
        'select damage, repair_until, region_id from buildings where kingdom_id = $1 and type = $2 and region_id = $3 for update',
        [kingdom.id, t.type, kingdom.capital_region_id],
      );
      if (!b) throw new ApiError(404, 'not_found');
      if (b.damage <= 0) throw new ApiError(409, 'nothing_to_repair');
      if (b.repair_until) throw new ApiError(409, 'repair_in_progress');
      quote = repairQuote(b.damage, bottom);
      key = `building:${b.region_id}:${t.type}`;
    } else if (t.kind === 'site') {
      const [s] = await tx.query<{ damage: number; repair_until: Date | null }>(
        'select damage, repair_until from site_staffing where kingdom_id = $1 and region_id = $2 and site_key = $3 for update',
        [kingdom.id, t.regionId, t.siteKey],
      );
      if (!s) throw new ApiError(404, 'not_found');
      if (s.damage <= 0) throw new ApiError(409, 'nothing_to_repair');
      if (s.repair_until) throw new ApiError(409, 'repair_in_progress');
      quote = repairQuote(s.damage, bottom);
      key = `site:${t.regionId}:${t.siteKey}`;
    } else {
      const [f] = await tx.query<{ kind: keyof typeof FORTS; hp: number; repair_until: Date | null }>(
        'select kind, hp, repair_until from fortifications where kingdom_id = $1 and col = $2 and row = $3 for update',
        [kingdom.id, t.col, t.row],
      );
      if (!f) throw new ApiError(404, 'not_found');
      const max = FORTS[f.kind].hp;
      if (f.hp >= max) throw new ApiError(409, 'nothing_to_repair');
      if (f.repair_until) throw new ApiError(409, 'repair_in_progress');
      quote = fortRepairQuote(f.hp, max, bottom);
      key = `fort:${t.col}:${t.row}`;
    }
    const stock = settledStock(kingdom, input.now);
    requireStock(stock.amounts, quote.cost);
    const negative: Partial<Record<ResourceId, number>> = {};
    for (const [r, n] of Object.entries(quote.cost) as [ResourceId, number][]) negative[r] = -n;
    await changeStock(tx, kingdom, stock, negative);
    const finishesAt = input.now + quote.hours * MS_PER_HOUR;
    if (t.kind === 'building')
      await tx.query(
        'update buildings set repair_until = $3 where kingdom_id = $1 and type = $2 and region_id = $4',
        [kingdom.id, t.type, iso(finishesAt), kingdom.capital_region_id],
      );
    else if (t.kind === 'site')
      await tx.query(
        'update site_staffing set repair_until = $4 where kingdom_id = $1 and region_id = $2 and site_key = $3',
        [kingdom.id, t.regionId, t.siteKey, iso(finishesAt)],
      );
    else
      await tx.query(
        'update fortifications set repair_until = $4 where kingdom_id = $1 and col = $2 and row = $3',
        [kingdom.id, t.col, t.row, iso(finishesAt)],
      );
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'repair_done', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
      [
        kingdom.season_id,
        JSON.stringify({ kingdomId: kingdom.id, target: t }),
        iso(finishesAt),
        `repair_done:${kingdom.id}:${key}:${iso(finishesAt)}`,
      ],
    );
    return { cost: quote.cost, finishesAt };
  });
}

/** `repair_done`: the work is finished, unless a new raid cancelled it meanwhile (repair_until cleared). */
export async function repairDone(
  tx: Queryable,
  payload: Record<string, unknown>,
  at: UtcMillis,
): Promise<void> {
  const kingdom = await lockKingdom(tx, String(payload['kingdomId']));
  const t = payload['target'] as RepairTarget | undefined;
  if (!kingdom || !t) return;
  let done = 0;
  if (t.kind === 'building') {
    done = (
      await tx.query(
        `update buildings set damage = 0, repair_until = null
         where kingdom_id = $1 and type = $2 and region_id = $4 and repair_until = $3 returning type`,
        [kingdom.id, t.type, iso(at), kingdom.capital_region_id],
      )
    ).length;
  } else if (t.kind === 'site') {
    done = (
      await tx.query(
        `update site_staffing set damage = 0, repair_until = null
         where kingdom_id = $1 and region_id = $2 and site_key = $3 and repair_until = $4
         returning region_id`,
        [kingdom.id, t.regionId, t.siteKey, iso(at)],
      )
    ).length;
  } else {
    const [f] = await tx.query<{ kind: keyof typeof FORTS }>(
      'select kind from fortifications where kingdom_id = $1 and col = $2 and row = $3 and repair_until = $4',
      [kingdom.id, t.col, t.row, iso(at)],
    );
    if (f) {
      await tx.query(
        'update fortifications set hp = $4, repair_until = null where kingdom_id = $1 and col = $2 and row = $3',
        [kingdom.id, t.col, t.row, FORTS[f.kind].hp],
      );
      done = 1;
    }
  }
  if (done === 0) return;
  await refreshEconomy(tx, kingdom, at);
  await enqueuePush(tx, kingdom.player_id, {
    title: 'الممالك',
    body: `${kingdom.name} · خلص التصليح`,
    url: '/',
  });
}
