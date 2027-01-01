/**
 * The camps (ECO-03, step two): private fights in turns that pay in resources. A try comes back every two hours; the
 * soldiers are a hundred of any kinds at the kingdom's own levels, and nobody dies. Only with `config.activeEconomy`.
 */
import type { Stage } from '../battle/den/rules.ts';

export type CampKind = 'small' | 'medium' | 'strong';
export const CAMP_GOALS = ['convoy', 'shields', 'swarm', 'carts'] as const;
export type CampGoal = (typeof CAMP_GOALS)[number];

export const CAMPS = {
  army: 100,
  tries: { everyHours: 2, most: 12, first: 6 },
  /** One prize, the same for every kingdom: it grows by the hour from the first to the last of the season. */
  prize: {
    from: 500,
    to: 900,
    /** How many of them the beast is worth to an average fighter. */
    beast: 5,
  },
  kinds: {
    small: { tries: 1, pays: 1 },
    medium: { tries: 2, pays: 2.6 },
    /** Every resource, and something for the next battle; once in a day of the season. */
    strong: { tries: 3, pays: 5 },
  } satisfies Record<CampKind, { tries: number; pays: number }>,
  /** What stands on the map at any time. The first always has the resource its kingdom is shortest of. */
  slots: ['small', 'small', 'medium', 'strong'] as readonly CampKind[],
  /** So many tries won fill a chest worth one prize. */
  chestEvery: 3,
  /** A lost fight pays this share when at least so many of them fell. */
  lost: { pays: 0.3, from: 0.4 },
  /** From opening a camp to its last word. */
  openMs: 20 * 60_000,
  /**
   * What each kind of camp is, before its size. Posts from left to right. Measured with hands made of numbers
   * (`camps.test.ts`), not yet by people.
   */
  stages: {
    /** The cart in the middle leaves: stop it. */
    convoy: {
      small: {
        flee: 4,
        harm: 0.7,
        posts: [
          ['tent', 'arrows', 12, 25],
          ['pen', 'charge', 16, 100],
          ['tent', 'arrows', 12, 25],
        ],
      },
      medium: {
        flee: 5,
        harm: 0.85,
        posts: [
          ['tower', 'arrows', 15, 40],
          ['pen', 'charge', 20, 150],
          ['tent', 'arrows', 15, 35],
        ],
      },
      strong: {
        flee: 6,
        harm: 1,
        posts: [
          ['tower', 'arrows', 18, 45],
          ['pen', 'charge', 24, 180],
          ['tower', 'arrows', 18, 45],
        ],
      },
    },
    /** Their leader stands behind the shields at his sides. */
    shields: {
      small: {
        sunset: 5,
        harm: 0.7,
        posts: [
          ['wall', 'rocks', 12, 25],
          ['chief', 'charge', 12, 45],
          ['wall', 'rocks', 12, 25],
        ],
      },
      medium: {
        sunset: 7,
        harm: 0.85,
        posts: [
          ['wall', 'rocks', 15, 40],
          ['chief', 'charge', 15, 85],
          ['fence', 'rocks', 15, 40],
        ],
      },
      strong: {
        sunset: 8,
        harm: 1,
        posts: [
          ['wall', 'rocks', 18, 45],
          ['chief', 'charge', 18, 110],
          ['wall', 'rocks', 18, 45],
        ],
      },
    },
    /** More come every round: so many have to fall before the sun is down. */
    swarm: {
      small: {
        sunset: 4,
        harm: 0.7,
        cull: 35,
        wave: 9,
        posts: [
          ['tower', 'arrows', 14, 200],
          ['barricade', 'charge', 14, 200],
          ['tower', 'arrows', 14, 200],
        ],
      },
      medium: {
        sunset: 5,
        harm: 0.85,
        cull: 50,
        wave: 12,
        posts: [
          ['tower', 'arrows', 17, 250],
          ['tent', 'arrows', 17, 250],
          ['tower', 'arrows', 17, 250],
        ],
      },
      strong: {
        sunset: 6,
        harm: 1,
        cull: 65,
        wave: 16,
        posts: [
          ['tower', 'arrows', 20, 300],
          ['barricade', 'charge', 20, 300],
          ['ledge', 'rocks', 20, 300],
        ],
      },
    },
    /** Two carts, one on each side. */
    carts: {
      small: {
        flee: 5,
        harm: 0.7,
        posts: [
          ['pen', 'charge', 13, 60],
          ['tent', 'arrows', 12, 35],
          ['pen', 'charge', 13, 60],
        ],
      },
      medium: {
        flee: 6,
        harm: 0.85,
        posts: [
          ['pen', 'charge', 16, 110],
          ['tower', 'arrows', 15, 75],
          ['pen', 'charge', 16, 110],
        ],
      },
      strong: {
        flee: 7,
        harm: 1,
        posts: [
          ['pen', 'charge', 20, 135],
          ['tower', 'arrows', 18, 75],
          ['pen', 'charge', 20, 135],
        ],
      },
    },
  } satisfies Record<
    CampGoal,
    Record<CampKind, Pick<Stage, 'harm' | 'posts' | 'flee' | 'cull' | 'wave'> & { sunset?: number }>
  >,
  /** What reaches the leader while a shield still stands. */
  shielded: 0.5,
} as const;
