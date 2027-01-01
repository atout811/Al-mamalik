/** Combat V6 kingdom-wide per-type levels (1..4), upgraded from the capital. Pure rules; the server persists. */
import { ACTIVE_ECONOMY } from '../config/activeEconomy.ts';
import type { StockCost } from '../config/economy.ts';
import {
  V6_LEVELS,
  V6_START_LEVEL,
  V6_UNITS,
  V6_UPGRADES,
  V6_UPGRADE_STEPS,
  isV6Unit,
  type V6Unit,
} from '../config/v6Units.ts';

export type UnitLevels = Readonly<Record<V6Unit, number>>;

/** Levels of a kingdom from stored rows; a missing or odd row is `V6_START_LEVEL`. */
export function levelsFromRows(rows: readonly { unit_type: string; level: number }[]): UnitLevels {
  const out = Object.fromEntries(V6_UNITS.map((u) => [u, V6_START_LEVEL])) as Record<V6Unit, number>;
  for (const r of rows)
    if (isV6Unit(r.unit_type) && Number.isInteger(r.level))
      out[r.unit_type] = Math.min(V6_LEVELS.max, Math.max(V6_LEVELS.min, r.level));
  return out;
}

export type UpgradeRefusal =
  'not_combat_v6' | 'unit_unavailable' | 'max_level' | 'upgrade_in_progress' | 'upgrade_not_open';

export type UpgradePlan =
  | {
      readonly ok: true;
      readonly unit: V6Unit;
      readonly fromLevel: number;
      readonly toLevel: number;
      readonly cost: StockCost;
      /** Base duration in ms before the season speed (`realMs`) is applied. */
      readonly durationMs: number;
    }
  | { readonly ok: false; readonly error: UpgradeRefusal };

const times = (cost: StockCost, n: number): StockCost =>
  Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, (v ?? 0) * n]));

export function planUpgrade(r: {
  readonly combatV6: boolean;
  readonly unit: string;
  readonly level: number;
  readonly running: boolean;
  /** A season whose resources come from playing: its own prices, and `opensAt` when the era has not come yet. */
  readonly active?: boolean;
  readonly opensAt?: number | null;
}): UpgradePlan {
  if (!r.combatV6) return { ok: false, error: 'not_combat_v6' };
  if (!isV6Unit(r.unit)) return { ok: false, error: 'unit_unavailable' };
  if (r.level >= V6_LEVELS.max) return { ok: false, error: 'max_level' };
  if (r.running) return { ok: false, error: 'upgrade_in_progress' };
  if (r.active && r.opensAt) return { ok: false, error: 'upgrade_not_open' };
  const step = V6_UPGRADE_STEPS[r.level - V6_LEVELS.min] ??
    V6_UPGRADE_STEPS[V6_UPGRADE_STEPS.length - 1] ?? { cost: 1, time: 1 };
  const def = V6_UPGRADES[r.unit];
  return {
    ok: true,
    unit: r.unit,
    fromLevel: r.level,
    toLevel: r.level + 1,
    cost:
      r.active && r.level >= 3
        ? ACTIVE_ECONOMY.upgrades.fourth
        : times(def.cost, r.active && r.level === 2 ? ACTIVE_ECONOMY.upgrades.third : step.cost),
    durationMs: def.seconds * step.time * 1000,
  };
}
