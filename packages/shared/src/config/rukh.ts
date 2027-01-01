/**
 * Numbers of the rukh, the second monster of a season (owner decision 2027-01-01; first a trial page). She is fought
 * like the scorpion: the same hundred men, the same hand, the same three coats. What is her own: she flies out of reach,
 * and she carries men off, who can be struck out of her talons. All times are milliseconds.
 */
import type { Squad } from './den.ts';
import type { Limb } from './scorpion.ts';

/** Her blows: the wind of her wings, the talons, three quick pecks. */
export type Swoop = 'gust' | 'grab' | 'peck';

export const RUKH = {
  health: 660,
  /** What one active player adds to the health she brings to a room. */
  healthPerPlayer: 1100,
  /** Her places go by the scorpion's names, so that orders, coats and screens are the same for both. */
  blows: { belly: 'gust', claws: 'grab', tail: 'peck' } as Readonly<Record<Limb, Swoop>>,
  /** Men lost to one blow that nobody stopped, for the usual sixty; pecks come three at a time, the gust takes from all. */
  blow: { gust: 12, grab: 15, peck: 5 },
  pecks: 3,
  fits: { gust: 'barq', grab: 'sakhr', peck: 'sanad' } as Readonly<Record<Swoop, Squad>>,
  /** What a blow from close by is worth while she is up in the air. */
  reach: 0.5,
  /** Turns of the player until she flies to her nest with the men she carries, and the turns of daylight that costs. */
  carries: 2,
  away: 2,
  /** Share of the carried who land on their feet, by the throw that frees them; the others can still be helped up. */
  freed: { perfect: 1, ok: 0.5, miss: 0 },
  tell: { gust: 760, grab: 720, peck: 520 },
  /** Between two pecks. */
  between: [300, 620],
  /** How often she circles once more before the grab, and how often when she rages. */
  circles: [0.45, 0.6],
  /** The wind blows on for so long: whoever lets go meanwhile holds it only by half. */
  lasts: 450,
} as const;
