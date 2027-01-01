/**
 * Numbers of the rukh, the second monster of a season (a proposal of 2027-01-01, not decided and in no season yet). She is
 * fought like the scorpion: the same hundred men, the same hand, the same three coats. What is her own: she flies out of
 * reach, and she carries men off, who can be struck out of her talons. All times are milliseconds.
 */
import type { Squad } from './den.ts';

export type Wing = 'wings' | 'talons' | 'beak';
export type Swoop = 'gust' | 'grab' | 'peck';

export const RUKH = {
  health: 660,
  sunset: 14,
  /** Men lost to one blow that nobody stopped, for the usual sixty; pecks come three at a time, the gust takes from all. */
  blow: { gust: 12, grab: 15, peck: 5 },
  pecks: 3,
  fits: { gust: 'barq', grab: 'sakhr', peck: 'sanad' } as Readonly<Record<Swoop, Squad>>,
  /** What a blow from close by is worth on a limb that is up in the air. */
  reach: 0.5,
  /** Turns of the player until the men she carries are gone for good. */
  carries: 2,
  /** Then she flies to her nest with them, and so many turns of daylight pass before she is back. */
  away: 2,
  /** Share of the carried who land on their feet, by the throw that frees them; the others can still be helped up. */
  freed: { perfect: 1, ok: 0.5, miss: 0 },
  tell: { gust: 760, grab: 720, peck: 520 },
  /** Between two pecks. */
  between: [300, 620],
  /** How often she circles once more before the grab, and how often when she rages. */
  circles: [0.45, 0.6],
} as const;
