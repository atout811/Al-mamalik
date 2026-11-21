import { RESOURCE_IDS, type ResourceId } from '../config/resources.ts';
import { STARVATION_LOSS_PER_HOUR, UNIT_IDS } from '../config/units.ts';
import { currentAmount, type ResourceState, type UtcMillis } from '../resources/currentAmount.ts';
import { unitTotal, type UnitCounts } from '../army/march.ts';

export function hoursUntilEmpty(state: ResourceState, now: UtcMillis): number | null {
  const amount = currentAmount(state, now);
  if (amount === 0 && state.ratePerHour <= 0) return 0;
  return state.ratePerHour < 0 ? amount / -state.ratePerHour : null;
}

export function economyRisks(resources: Readonly<Record<ResourceId, ResourceState>>, now: UtcMillis) {
  return RESOURCE_IDS.flatMap((resource) => {
    const state = resources[resource];
    const emptyInHours = hoursUntilEmpty(state, now);
    return state.ratePerHour < 0 || (resource === 'food' && emptyInHours === 0)
      ? [{ resource, ratePerHour: state.ratePerHour, emptyInHours }]
      : [];
  });
}

/** Assign five percent losses across the army, rounding to at least one troop. */
export function starveArmy(units: UnitCounts, protectedTroops = 0): UnitCounts {
  const total = unitTotal(units);
  if (total <= protectedTroops) return units;
  let left = Math.min(total - protectedTroops, Math.max(1, Math.floor(total * STARVATION_LOSS_PER_HOUR)));
  const shares = UNIT_IDS.map((unit) => ({
    unit,
    count: units[unit] ?? 0,
    loss: ((units[unit] ?? 0) / total) * left,
  }));
  const survivors: Partial<Record<(typeof UNIT_IDS)[number], number>> = {};
  for (const { unit, count, loss } of shares) {
    if (count > 0) survivors[unit] = count - Math.floor(loss);
    left -= Math.floor(loss);
  }
  shares.sort((a, b) => (b.loss % 1) - (a.loss % 1));
  for (const { unit } of shares.slice(0, left)) survivors[unit] = (survivors[unit] ?? 0) - 1;
  return Object.fromEntries(Object.entries(survivors).filter(([, count]) => count > 0));
}
