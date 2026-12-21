/**
 * Formations config for Tactical Ranks (`sim_version: 13`: 1–8 squads, up to 100 fighting + 50 reserve = 150 cap)
 * and legacy Hex (`FORMATION_HEX`: 12 fighters on 7×4 deploy zone, read-only replays/tests).
 */
export const FORMATION = {
  templatesMax: 5,
  templateNameMax: 24,
} as const;

export const FORMATION_HEX = {
  maxFighters: 12,
  reserveMax: 6,
  garrisonMax: 18,
  minDistance: 11,
  maxX: 100,
  maxY: 200,
} as const;

/** Active combat formation caps (Tactical Ranks, owner decision 2026-12-21). */
export const FORMATION_V6 = {
  maxFighters: 100,
  maxSquads: 8,
  minSquadSize: 5,
  reserveMax: 50,
  garrisonMax: 150,
  minDistance: 11,
  maxX: 400,
  maxY: 540,
} as const;
