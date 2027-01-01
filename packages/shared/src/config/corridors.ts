/**
 * Numbers of the corridors: five fights that end in a power for the kingdom (owner's idea 2026-12-31). One rule holds all
 * the way down a corridor, and each stage adds one thing. The storm's were played by the owner on the trial page
 * (2027-01-01); the numbers were measured with hands made of numbers.
 */
import type { Kind, Onset } from './den.ts';

/** Raise it with every change here or in `battle/corridor/`: a fight that is kept goes on only by the same rules. */
export const CORRIDOR_RULES = 1;

export interface StageRow {
  readonly goal: 'door' | 'cull' | 'chief';
  /** What their blows cost, against a full den. */
  readonly harm: number;
  readonly sunset: number;
  /** Who holds which side: what stands there, how they strike, how many, and what it takes. */
  readonly posts: readonly (readonly [Kind, Onset, number, number])[];
  /** So many of them have to fall; and so many more come after each round. */
  readonly cull?: number;
  readonly wave?: number;
  readonly flee?: number;
  readonly shy?: boolean;
  readonly bolts?: 1 | 2;
  /** He has the corridor's power here, once. */
  readonly power?: boolean;
}

export const STORM = {
  /** As many as go down the path, of any kinds and in any numbers: one squad of each kind. */
  army: 100,
  /** What an even army of three has in a squad: a larger one strikes harder, a smaller one hides from the sky. */
  squad: 33,
  stage: {
    /** What the size of a squad tells here. */
    grow: 0.6,
    /** Bandits on a post against one of the den, and how many more fall to a blow. */
    crew: 1.67,
    deadly: 1.9,
    /** It rains here: fire is worth this much. */
    rain: 0.35,
    /** Share of the men on a post who fall to a bolt, and what it takes off the post itself. */
    fells: 0.8,
    cracks: 0.3,
    /** Share of the squad in front, and the bandits who are held there when it falls. */
    row: 0.5,
    held: 0.8,
    /** The player's own storm on a post, against a bolt from the sky. */
    own: { perfect: 1, ok: 0.6, miss: 0 },
    /** Share of a lit post that runs from the light. */
    runs: 0.5,
  },
  /** One rule more at each step; the thickest crowd draws the bolt in all of them. */
  stages: [
    {
      goal: 'door',
      harm: 0.75,
      sunset: 7,
      posts: [
        ['ledge', 'rocks', 22, 60],
        ['barricade', 'charge', 31, 320],
        ['tower', 'arrows', 22, 60],
      ],
    },
    {
      /** More of them come after every round: posts matter little here, crowds do. */
      goal: 'cull',
      harm: 1,
      sunset: 6,
      cull: 145,
      wave: 22,
      posts: [
        ['barricade', 'charge', 20, 400],
        ['tower', 'arrows', 20, 400],
        ['barricade', 'charge', 20, 400],
      ],
    },
    {
      /** They run from the light, and their chief is about to ride away. */
      goal: 'chief',
      harm: 1.1,
      sunset: 9,
      flee: 7,
      shy: true,
      posts: [
        ['tent', 'arrows', 22, 60],
        ['chief', 'charge', 26, 315],
        ['pen', 'charge', 22, 60],
      ],
    },
    {
      /** Two bolts, on the two thickest crowds. One storm is his own. */
      goal: 'chief',
      harm: 1.3,
      sunset: 9,
      bolts: 2,
      power: true,
      posts: [
        ['tower', 'arrows', 27, 90],
        ['chief', 'charge', 31, 540],
        ['wall', 'rocks', 27, 90],
      ],
    },
  ] as readonly StageRow[],
  beast: {
    grow: 0.75,
    /** Struck from close by on the limb she holds up: the bolt runs back into her. */
    back: { perfect: 30, ok: 20, miss: 0 },
    /** Else she drinks it: it heals her, and her next blow takes this many times the men. */
    charged: 1.6,
    drinks: 110,
    /** Held on the lit row, she takes it herself. */
    held: 40,
    row: 0.55,
    /** The player's own storm, once in a fight: three bolts that no coat stops. It never ends the fight by itself. */
    power: { each: 24, quality: { perfect: 1, ok: 0.6, miss: 0 }, stops: 2 },
  },
} as const;
