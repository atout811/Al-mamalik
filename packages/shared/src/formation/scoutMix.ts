/** What a scout tells of an army: how big and of what, never how it stands. Prototype (`?trial=1`). */
import { V6_UNITS, type V6Unit } from '../config/v6Units.ts';
import type { RanksTarget } from '../battle/ranks/types.ts';
import { RANKS_TARGETS, SCOUT_MIX } from '../config/battleBrain.ts';

export interface ScoutMix {
  /** Rounded: a scout counts from afar. */
  readonly total: number;
  readonly many: readonly V6Unit[];
  readonly some: readonly V6Unit[];
  readonly few: readonly V6Unit[];
}

export function scoutMix(units: Partial<Record<V6Unit, number>>): ScoutMix {
  const all = V6_UNITS.reduce((n, u) => n + (units[u] ?? 0), 0);
  const between = (lo: number, hi: number) =>
    V6_UNITS.filter((u) => {
      const share = (units[u] ?? 0) / Math.max(1, all);
      return share > 0 && share >= lo && share < hi;
    });
  return {
    total: all < SCOUT_MIX.round ? all : Math.round(all / SCOUT_MIX.round) * SCOUT_MIX.round,
    many: between(SCOUT_MIX.many, Infinity),
    some: between(SCOUT_MIX.some, SCOUT_MIX.many),
    few: between(0, SCOUT_MIX.some),
  };
}

/** Did the scout see anyone of this group? */
export const scoutSaw = (mix: ScoutMix, target: RanksTarget): boolean =>
  [...mix.many, ...mix.some, ...mix.few].some((u) => RANKS_TARGETS[target].includes(u));
