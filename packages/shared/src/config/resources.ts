/**
 * Resources (GDD § الموارد والاقتصاد). All numbers are first-pass values.
 * Population is not a stockpiled resource; houses raise its cap (see buildings.ts).
 */

export const RESOURCE_IDS = ['food', 'wood', 'stone', 'iron', 'gold', 'horses'] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

/** A full bundle of every resource. */
export type ResourceAmounts = Readonly<Record<ResourceId, number>>;
/** A cost or upkeep that only names the resources it uses. */
export type ResourceCost = Readonly<Partial<Record<ResourceId, number>>>;

export interface ResourceDef {
  readonly id: ResourceId;
  readonly nameAr: string;
  readonly nameEn: string;
}

export const RESOURCES: readonly ResourceDef[] = [
  { id: 'food', nameAr: 'أكل', nameEn: 'Food' },
  { id: 'wood', nameAr: 'خشب', nameEn: 'Wood' },
  { id: 'stone', nameAr: 'حجر', nameEn: 'Stone' },
  { id: 'iron', nameAr: 'حديد', nameEn: 'Iron' },
  { id: 'gold', nameAr: 'دهب', nameEn: 'Gold' },
  // The GDD has pastures produce horses and knights cost horses, so horses are stockpiled too.
  { id: 'horses', nameAr: 'خيول', nameEn: 'Horses' },
];

/** Storage holds this many hours of production (design rule 3: nobody is punished for having a job). */
export const STORAGE_HOURS = 12;
export const UPKEEP_WARNING_HOURS = 12;

/**
 * Floor for every storage cap, so a brand-new kingdom with tiny production can still save up for
 * its first buildings. Storehouse/granary levels raise this floor.
 */
export const MIN_STORAGE_CAP = 1000;

export const STARTING_RESOURCES: ResourceAmounts = {
  food: 600,
  wood: 600,
  stone: 400,
  iron: 150,
  gold: 300,
  horses: 0,
};

/** Production the capital gives on its own, before any production buildings. Per hour. */
export const CAPITAL_BASE_RATE_PER_HOUR: ResourceAmounts = {
  food: 30,
  wood: 30,
  stone: 15,
  iron: 5,
  gold: 20,
  horses: 0,
};

/** Starting population, and the population cap the capital gives before any houses. */
export const STARTING_POPULATION = 40;
export const CAPITAL_BASE_POPULATION_CAP = 60;

/** How many recent completions the kingdom view lists. */
export const RECENT_RESULTS_LIMIT = 20;
