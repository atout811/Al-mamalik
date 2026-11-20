/** Siege by starvation: pure timing and famine maths. The server schedules the events these numbers give. */
import type { UnitCounts } from '../army/march.ts';
import { STARVATION } from '../config/siege.ts';
import { UNIT_IDS, UNITS } from '../config/units.ts';
import type { UtcMillis } from '../resources/currentAmount.ts';
import { addAwakeTime } from '../time/truce.ts';

const HOUR = 3_600_000;

/** Food the besieged place eats per hour: its people plus every soldier's upkeep. */
export function siegeFoodPerHour(garrison: UnitCounts): number {
  let n: number = STARVATION.baseFoodPerHour;
  for (const u of UNIT_IDS) n += (garrison[u] ?? 0) * (UNITS[u].upkeepPerHour.food ?? 0);
  return n;
}

export interface StarvationPlan {
  readonly hoursToFamine: number;
  readonly foodOutAt: UtcMillis;
  readonly famineEndsAt: UtcMillis;
}

/**
 * When the food runs out (famine starts) and when the famine ends (surrender). `foodStock` is what the
 * defender held when the siege began. Both times skip the night truce.
 */
export function planStarvation(input: {
  foodStock: number;
  garrison: UnitCounts;
  startedAt: UtcMillis;
  famineHours?: number;
}): StarvationPlan {
  const raw = Math.max(0, input.foodStock) / siegeFoodPerHour(input.garrison);
  const hoursToFamine = Math.min(
    STARVATION.maxHoursToFamine,
    Math.max(STARVATION.minHoursToFamine, Math.ceil(raw)),
  );
  const foodOutAt = addAwakeTime(input.startedAt, hoursToFamine * HOUR);
  const famineEndsAt = addAwakeTime(foodOutAt, (input.famineHours ?? STARVATION.famineHours) * HOUR);
  return { hoursToFamine, foodOutAt, famineEndsAt };
}

/** The garrison after the famine starts: `pct`% of every unit type is gone (rounded up, so at least one dies). */
export function applyFamine(units: UnitCounts, pct: number = STARVATION.famineLossPct): UnitCounts {
  const out: Partial<Record<(typeof UNIT_IDS)[number], number>> = {};
  for (const u of UNIT_IDS) {
    const n = Math.floor(units[u] ?? 0);
    if (n <= 0) continue;
    const left = n - Math.min(n, Math.max(1, Math.ceil((n * pct) / 100)));
    if (left > 0) out[u] = left;
  }
  return out;
}
