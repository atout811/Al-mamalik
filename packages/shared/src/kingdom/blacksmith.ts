import { BLACKSMITH } from '../config/lateGame.ts';

/** Strength multiplier of a kingdom's units in permille, from its blacksmith level (0 = no blacksmith). */
export const blacksmithPermille = (level: number): number =>
  1000 + BLACKSMITH.strengthPermillePerLevel * Math.max(0, Math.floor(level));
