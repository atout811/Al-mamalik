/** The one thing he is saving for: kept on this phone, and every camp says how far it takes him. No rule depends on it. */
import { STOCK_RESOURCES, isV6Unit, type StockCost, type StockResource, type V6Unit } from '@mamalik/shared';
import type { UpgradeRow } from '../season/trainV6.ts';

const KEY = 'camp-goal';
export type Stock = Readonly<Record<StockResource, number>>;

export function goalUnit(): V6Unit | null {
  try {
    const u = localStorage.getItem(KEY) ?? '';
    return isV6Unit(u) ? u : null;
  } catch {
    return null;
  }
}
export function pinGoal(unit: V6Unit): void {
  try {
    localStorage.setItem(KEY, unit);
  } catch {
    /* It is asked for again next time. */
  }
}

/** How much of the price he has, 0 to 1. What is over in one resource does not count for another. */
export function savedFor(cost: StockCost, have: Stock): number {
  const all = STOCK_RESOURCES.reduce((n, r) => n + (cost[r] ?? 0), 0);
  if (all <= 0) return 1;
  return STOCK_RESOURCES.reduce((n, r) => n + Math.min(cost[r] ?? 0, Math.max(0, have[r])), 0) / all;
}
/** How much nearer a prize brings him. */
export function nearer(cost: StockCost, have: Stock, pays: StockCost): number {
  const after = Object.fromEntries(STOCK_RESOURCES.map((r) => [r, have[r] + (pays[r] ?? 0)])) as Record<
    StockResource,
    number
  >;
  return savedFor(cost, after) - savedFor(cost, have);
}
/** Whole percent, never 100 before it is all there. */
export const percentOf = (share: number): number =>
  share >= 1 ? 100 : Math.min(99, Math.round(share * 100));

/** What may still be pinned: whatever has a next level. */
export const pinnable = (rows: readonly UpgradeRow[]): UpgradeRow[] => rows.filter((r) => r.state !== 'max');
