import { BANDIT_REINFORCEMENTS } from '../config/map.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import { unitTotal, type UnitCounts } from '../army/march.ts';

/** Neutral camps reinforce between battles, with a bounded number of recruitment intervals. */
export function banditsAt(units: UnitCounts, since: UtcMillis, now: UtcMillis): UnitCounts {
  if (!unitTotal(units)) return units;
  const { intervalHours, spearmen, maxIntervals } = BANDIT_REINFORCEMENTS;
  const intervals = Math.min(
    maxIntervals,
    Math.max(0, Math.floor((now - since) / (intervalHours * MS_PER_HOUR))),
  );
  return { ...units, spearman: (units.spearman ?? 0) + spearmen * intervals };
}
