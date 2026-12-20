/**
 * Formations config for Combat Hex (7x4 deploy zone, 12 fighters + 6 reserve = 18 barracks cap).
 */
export const FORMATION = {
  templatesMax: 5,
  templateNameMax: 24,
} as const;

export const FORMATION_V6 = {
  maxFighters: 12,
  reserveMax: 6,
  garrisonMax: 18,
  /** Two fighters may not stand closer than this. */
  minDistance: 11,
  /** Highest x / y a stored fighter may have (the database CHECK uses the same numbers). */
  maxX: 100,
  maxY: 200,
} as const;
