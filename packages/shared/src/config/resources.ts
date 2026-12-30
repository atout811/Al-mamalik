/**
 * Resources (GDD § الموارد والاقتصاد). All numbers are first-pass values.
 * Population is not a stockpiled resource; houses raise its cap (see buildings.ts).
 */

export const RESOURCE_IDS = ['food', 'wood', 'stone', 'iron', 'gold', 'horses'] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];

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
