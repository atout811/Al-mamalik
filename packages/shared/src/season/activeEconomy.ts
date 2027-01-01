/** Resources that come from playing, as a season's rule (ECO-03). Pure functions; the server keeps the chests. */
import { ACTIVE_ECONOMY } from '../config/activeEconomy.ts';
import { STOCK_RESOURCES, type StockAmounts, type StockCost, type StockResource } from '../config/economy.ts';
import { stockAt, zeroStock, type Stockpile } from '../economy/economy.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import type { EraPlan } from './eras.ts';

/** `seasons.config.activeEconomy`: set when the season starts, never changed after. */
export const seasonIsActiveEconomy = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'activeEconomy' in config && config.activeEconomy === true;

/** A prize that did not fit: it waits here, does not stop the buildings, and nobody can take it. */
export interface ChestView {
  readonly id: string;
  /** What filled it: `tries`, `camp`, `expedition`, `beast` or `loot`. */
  readonly from: string;
  readonly holds: StockCost;
  readonly expiresAt: number;
}

/** When a kind may be raised to this level: the third with the pacts, the fourth with the castle. Null: any time. */
export function upgradeOpensAt(
  toLevel: number,
  plan: EraPlan | null | undefined,
  now: number,
): number | null {
  const at = !plan ? null : toLevel >= 4 ? plan.castleAt : toLevel === 3 ? plan.warAt : null;
  return at !== null && now < at ? at : null;
}

/** Splits a prize: what the storehouse still takes, and what is left for the chest. Whole units only. */
export function fitStock(
  stock: Stockpile,
  prize: StockCost,
  now: UtcMillis,
): { readonly in: StockCost; readonly over: StockCost } {
  const have = stockAt(stock, now);
  const put: Partial<Record<StockResource, number>> = {};
  const over: Partial<Record<StockResource, number>> = {};
  for (const r of STOCK_RESOURCES) {
    const n = Math.floor(prize[r] ?? 0);
    if (n <= 0) continue;
    const room = Math.max(0, Math.min(n, Math.floor(stock[r].cap - have[r])));
    if (room > 0) put[r] = room;
    if (n > room) over[r] = n - room;
  }
  return { in: put, over };
}

export const sumStock = (a: StockCost): number => STOCK_RESOURCES.reduce((n, r) => n + (a[r] ?? 0), 0);

const scaled = (a: StockCost, share: number): StockCost =>
  Object.fromEntries(
    STOCK_RESOURCES.map((r) => [r, Math.floor((a[r] ?? 0) * share)] as const).filter(([, n]) => n > 0),
  );

/**
 * What a raid takes. `share`: of the stock, as in every season. `soldiers`: who come home. `taken`: what others took
 * from this kingdom in the last day. `easy`: nobody stood there, or its owner has been away for a day.
 */
export function activeLoot(r: {
  readonly stock: StockAmounts;
  readonly share: number;
  readonly soldiers: number;
  /** Already on their backs. */
  readonly carried: number;
  readonly taken: number;
  readonly easy: boolean;
}): StockCost {
  const { perSoldier, victimMax, easy } = ACTIVE_ECONOMY.loot;
  const full = zeroStock();
  for (const k of STOCK_RESOURCES) full[k] = Math.max(0, r.stock[k]) * r.share * (r.easy ? easy : 1);
  const want = sumStock(full);
  const most = Math.max(0, Math.min(r.soldiers * perSoldier - r.carried, victimMax - r.taken));
  return want <= 0 ? {} : scaled(full, Math.min(1, most / want));
}
