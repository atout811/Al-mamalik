/** A finished battle that did not reach the server: kept on this phone until it does. */
import { assault, den, type WaitingOrdersCommand } from '@mamalik/shared';

const KEY = 'assault-unsent';
export interface Unsent extends WaitingOrdersCommand {
  readonly roomId: string;
}
export function keepUnsent(store: Storage | null, u: Unsent): void {
  try {
    store?.setItem(KEY, JSON.stringify(u));
  } catch {
    /* Full or private: the orders sent on the way still count. */
  }
}
export function unsent(store: Storage | null, roomId: string): Unsent | null {
  try {
    const u = JSON.parse(store?.getItem(KEY) ?? 'null') as Unsent | null;
    if (!u || u.roomId !== roomId) return null;
    const known = [assault.OrdersSchema, den.OrdersSchema].some((s) => s.safeParse(u.orders).success);
    return known ? u : null;
  } catch {
    return null;
  }
}
export function dropUnsent(store: Storage | null): void {
  try {
    store?.removeItem(KEY);
  } catch {
    /* Nothing was kept. */
  }
}
