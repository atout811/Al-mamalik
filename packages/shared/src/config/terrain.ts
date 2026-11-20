/** Terrain types (GDD § الخريطة والأراضي). Combat and movement modifiers are first-pass values. */

export const TERRAIN_IDS = [
  'plains',
  'forest',
  'mountain',
  'river',
  'gold_mine',
  'pasture',
  'ruins',
  'great_citadel',
] as const;
export type TerrainId = (typeof TERRAIN_IDS)[number];

export interface TerrainDef {
  readonly id: TerrainId;
  readonly nameAr: string;
  readonly nameEn: string;
  /** Multiplier on defender strength in this region. */
  readonly defenceMultiplier: number;
  /** Extra multiplier for defending archers (forests). */
  readonly defendingArcherMultiplier: number;
  /** Multiplier on army speed when entering this region (below 1 is slower). */
  readonly marchSpeedMultiplier: number;
}

function terrain(
  id: TerrainId,
  nameAr: string,
  nameEn: string,
  mods: Partial<
    Pick<TerrainDef, 'defenceMultiplier' | 'defendingArcherMultiplier' | 'marchSpeedMultiplier'>
  > = {},
): TerrainDef {
  return {
    id,
    nameAr,
    nameEn,
    defenceMultiplier: mods.defenceMultiplier ?? 1,
    defendingArcherMultiplier: mods.defendingArcherMultiplier ?? 1,
    marchSpeedMultiplier: mods.marchSpeedMultiplier ?? 1,
  };
}

export const TERRAINS: Readonly<Record<TerrainId, TerrainDef>> = {
  plains: terrain('plains', 'سهول', 'Plains'),
  forest: terrain('forest', 'غابات', 'Forest', { defendingArcherMultiplier: 1.25 }),
  mountain: terrain('mountain', 'جبال', 'Mountains', { defenceMultiplier: 1.25, marchSpeedMultiplier: 0.75 }),
  river: terrain('river', 'ضفاف نهر', 'Riverbank'),
  gold_mine: terrain('gold_mine', 'منجم دهب', 'Gold mine'),
  pasture: terrain('pasture', 'مراعي', 'Pasture'),
  ruins: terrain('ruins', 'أطلال', 'Ruins'),
  great_citadel: terrain('great_citadel', 'القلعة الكبرى', 'Great Citadel', { defenceMultiplier: 1.5 }),
};

/** Crossing a river edge (region_adjacency.crosses_river) slows the army by this factor. */
export const RIVER_CROSSING_SPEED_MULTIPLIER = 0.8;
