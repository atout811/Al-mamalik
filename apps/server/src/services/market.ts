/**
 * The gold market (owner decision, 2026-12-12): buy and sell bundles of food, wood, stone and iron for gold.
 * Rules and prices live in `@mamalik/shared` (market/market.ts); this file reads the day's counters, settles the
 * lazy stockpile, applies one trade atomically and keeps the starvation and desertion events in step.
 */
import {
  MARKET,
  addStock,
  applyToCounters,
  emptyCounters,
  marketDayKey,
  marketLines,
  nextClashAt,
  planMarketTrade,
  seasonSettingsFrom,
  spendStock,
  stockAt,
  type ClashClock,
  type MarketCounters,
  type MarketTradeCommand,
  type MarketView,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { scheduleDesertion, scheduleStarvation } from './upkeep.ts';

const REFUSAL_CODE = {
  bad_quantity: 'market_bad_quantity',
  not_enough_gold: 'market_not_enough_gold',
  not_enough_resource: 'market_not_enough_resource',
  resource_full: 'market_resource_full',
  gold_full: 'market_gold_full',
} as const;

/** The season's clash axis: the market day resets at the daily clash (21:00 Cairo, or its virtual twin). */
async function marketClock(q: Queryable, kingdomId: string): Promise<ClashClock> {
  const [row] = await q.query<{ config: unknown; starts_at: Date | null }>(
    `select s.config, s.starts_at from kingdoms k join seasons s on s.id = k.season_id where k.id = $1`,
    [kingdomId],
  );
  if (!row) throw new ApiError(404, 'not_found');
  return {
    startsAt: row.starts_at?.getTime() ?? 0,
    speed: seasonSettingsFrom(row.config).speed,
  };
}

async function readCounters(q: Queryable, kingdomId: string, day: string): Promise<MarketCounters> {
  const rows = await q.query<{ resource: string; bought: number; sold: number }>(
    'select resource, bought, sold from market_counters where kingdom_id = $1 and market_day = $2',
    [kingdomId, day],
  );
  const out = { ...emptyCounters() } as Record<string, { bought: number; sold: number }>;
  for (const r of rows) out[r.resource] = { bought: Number(r.bought), sold: Number(r.sold) };
  return out as MarketCounters;
}

function view(day: string, counters: MarketCounters, clock: ClashClock, at: UtcMillis): MarketView {
  return {
    day,
    resetsAt: nextClashAt(at, clock),
    maxQuantity: MARKET.maxQuantity,
    lines: marketLines(counters),
  };
}

/** Today's prices for the kingdom (read only). */
export async function readMarket(db: Queryable, kingdomId: string, at: UtcMillis): Promise<MarketView> {
  const clock = await marketClock(db, kingdomId);
  const day = marketDayKey(at, clock);
  return view(day, await readCounters(db, kingdomId, day), clock, at);
}

/** Validates against the shared rules, then pays and delivers in one transaction. */
export async function marketTrade(
  db: Db,
  kingdomId: string,
  cmd: MarketTradeCommand,
  at: UtcMillis,
): Promise<MarketView> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    // The kingdom row lock serialises this kingdom's trades, so counters cannot be raced.
    const stock = await lockStock(tx, kingdomId);
    const clock = await marketClock(tx, kingdomId);
    const day = marketDayKey(at, clock);
    const counters = await readCounters(tx, kingdomId, day);
    const plan = planMarketTrade({
      side: cmd.side,
      resource: cmd.resource,
      quantity: cmd.quantity,
      counters,
      have: stockAt(stock, at),
      cap: Object.fromEntries(Object.entries(stock).map(([r, s]) => [r, s.cap])) as never,
    });
    if (!plan.ok) throw new ApiError(409, REFUSAL_CODE[plan.error]);
    const next =
      plan.side === 'buy'
        ? addStock(spendStock(stock, { gold: plan.gold }, at), { [plan.resource]: plan.units }, at)
        : addStock(spendStock(stock, { [plan.resource]: plan.units }, at), { gold: plan.gold }, at);
    await writeStock(tx, kingdomId, next);
    await scheduleStarvation(tx, kingdomId, next, at);
    await scheduleDesertion(tx, kingdomId, next, at);
    const after = applyToCounters(counters, plan);
    const c = after[plan.resource];
    await tx.query(
      `insert into market_counters (kingdom_id, market_day, resource, bought, sold, updated_at)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (kingdom_id, market_day, resource)
       do update set bought = excluded.bought, sold = excluded.sold, updated_at = excluded.updated_at`,
      [kingdomId, day, plan.resource, c.bought, c.sold, new Date(at).toISOString()],
    );
    return view(day, after, clock, at);
  });
}
