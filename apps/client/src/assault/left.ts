/** A finished battle that did not reach the server: kept on this phone until it does. */
import { assault, type AssaultOrdersCommand } from '@mamalik/shared';

const KEY = 'assault-unsent';
export interface Unsent extends AssaultOrdersCommand {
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
    return u && u.roomId === roomId && assault.OrdersSchema.safeParse(u.orders).success ? u : null;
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
