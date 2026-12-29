/**
 * The war rules of seasons with `config.warRules` (owner decision 2026-12-29): slower training, returning wounded, one
 * army on the road per target, the siege, and soldiers who walk in from inside. Older seasons keep their own rules.
 */
import { z } from 'zod';
import { FORMATION_V6 } from '../config/formation.ts';
import { WAR_RULES } from '../config/warRules.ts';
import { suppliedRegions } from '../map/visibility.ts';
import type { SimCounts } from '../training/training.ts';

/** `seasons.config.warRules`: set when the season starts, never changed after. */
export const seasonHasWarRules = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'warRules' in config && config.warRules === true;

/** Multiplies `trainMs`. A region with no road to its capital trains slower still. */
export const warTrainFactor = (supplied: boolean): number =>
  WAR_RULES.trainFactor * (supplied ? 1 : WAR_RULES.siegeTrainFactor);

/** One order may fill the whole region; the barracks level only makes it faster. */
export const WAR_MAX_ORDER = FORMATION_V6.garrisonMax;

type Counts = Readonly<Record<string, number | undefined>>;
const total = (c: Counts): number => Object.values(c).reduce<number>((n, v) => n + (v ?? 0), 0);

/** The fallen of a side that held its region who come back, by type (rounded down). */
export function returningWounded(before: Counts, left: Counts): SimCounts {
  const back: Record<string, number> = {};
  for (const [unit, n] of Object.entries(before)) {
    const some = Math.floor(((n ?? 0) - (left[unit] ?? 0)) * WAR_RULES.woundedReturn);
    if (some > 0) back[unit] = some;
  }
  return back as SimCounts;
}

export interface WarMap {
  readonly kingdomId: string;
  readonly capitalId: string | null;
  readonly regions: readonly { readonly id: string; readonly ownerId: string | null }[];
  readonly roads: readonly { readonly a: string; readonly b: string }[];
}

/** Own regions with no road to the capital through own land. */
export function besiegedRegions(map: WarMap): string[] {
  const supplied = suppliedRegions(
    {
      regions: map.regions.map((r) => ({ id: r.id, ownerKingdomId: r.ownerId })),
      edges: map.roads,
      myKingdomId: map.kingdomId,
    },
    map.capitalId,
  );
  return map.regions.filter((r) => r.ownerId === map.kingdomId && !supplied.has(r.id)).map((r) => r.id);
}

/** Regions that lost their road when `lost` was taken: not the ones that were cut off already. */
export function newlyBesieged(map: WarMap, lost: readonly string[]): string[] {
  const before = new Set(
    besiegedRegions({
      ...map,
      regions: map.regions.map((r) => (lost.includes(r.id) ? { ...r, ownerId: map.kingdomId } : r)),
    }),
  );
  return besiegedRegions(map).filter((id) => !before.has(id));
}

/** An inner region touches no other player's land. Bandit and empty land do not count. */
export function isInnerRegion(map: WarMap, regionId: string): boolean {
  const owner = new Map(map.regions.map((r) => [r.id, r.ownerId]));
  return !map.roads.some(({ a, b }) => {
    const other = a === regionId ? b : b === regionId ? a : null;
    const k = other === null ? null : owner.get(other);
    return !!k && k !== map.kingdomId;
  });
}

/** `take` soldiers in the same mix as `have` (largest remainders get the spare places). */
export function sameMix(have: Counts, take: number): SimCounts {
  const all = total(have);
  if (take >= all) return { ...have } as SimCounts;
  const parts = Object.entries(have)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([unit, n]) => {
      const exact = ((n ?? 0) * take) / all;
      return { unit, n: Math.floor(exact), rest: exact - Math.floor(exact) };
    });
  let spare = take - parts.reduce((n, p) => n + p.n, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest)) if (spare-- > 0) p.n++;
  return Object.fromEntries(parts.filter((p) => p.n > 0).map((p) => [p.unit, p.n])) as SimCounts;
}

export interface RefillNeed {
  /** Soldiers standing in the region or walking to it. */
  readonly present: number;
  /** `present` plus the training that still holds a place under the region's cap. */
  readonly load: number;
}
/** How many soldiers the region still asks for from inside. */
export const refillNeed = ({ present, load }: RefillNeed): number =>
  Math.max(0, Math.min(WAR_RULES.refillTo - present, FORMATION_V6.garrisonMax - load));

/** What one inner region gives towards `need`: nothing below the smallest group worth a walk. */
export function refillShare(have: Counts, need: number): SimCounts | null {
  const take = Math.min(need, total(have) - WAR_RULES.refillKeep);
  return take < WAR_RULES.refillMin ? null : sameMix(have, take);
}

/** `POST /rooms/:id/regions/:regionId/refill`. */
export const RefillCommand = z.strictObject({ on: z.boolean() });
export type RefillCommand = z.infer<typeof RefillCommand>;
