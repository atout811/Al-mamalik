import { currentAmount, type ResourceState } from '@mamalik/shared';

/** A snapshot cannot attribute an existing surplus to a particular loot or refund event.
 * Production may fill the cap but may never increase an existing surplus. */
export function resourceSnapshot(state: ResourceState, now: number) {
  const { amount, cap } = state;
  const cur = currentAmount(state, now);
  let violation: string | null = null;
  if (amount < -0.001) violation = `negative (${amount})`;
  else if (cap < 0) violation = `negative cap (${cap})`;
  else if (cur > Math.max(cap, amount) + 0.001) violation = `production overflow (${cur})`;
  return { cur, cap, violation };
}
