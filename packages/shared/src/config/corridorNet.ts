/**
 * Numbers of the net's corridor («دهليز الفخاخ»): whoever steps on a hidden net first is caught in it, his men or theirs.
 * Measured with hands made of numbers, not played by anybody yet.
 */
import type { StageRow } from './corridors.ts';

export interface NetRow extends StageRow {
  /** Nets that lie hidden at the same time. */
  readonly nets: 1 | 2;
  /** Share of the rounds in which a net nobody stepped on is laid somewhere else. */
  readonly moves: number;
  /** They lay it where he struck last. */
  readonly follows?: boolean;
  /** They rake the sand somewhere else as well, and nothing lies there. */
  readonly fake?: boolean;
}

export const NET = {
  /** What an even army of three has in a squad. */
  squad: 33,
  stage: {
    grow: 0.4,
    crew: 1.67,
    deadly: 1.9,
    /** Turns a squad sits in the net, and the share of it that falls there. */
    hold: 2,
    hurt: 0.3,
    /** Rounds without a net after one has sprung. */
    gap: 1,
    /** Share of a new net's places that are in the middle while all three stand. */
    middle: 0.75,
    /** Share of the bandits on a post who fall when they run into it themselves. */
    fells: 0.6,
    /** His own net: so many of its three pegs have to hold for the post to lose its blow. */
    pegs: 2,
  },
  stages: [
    {
      goal: 'door',
      harm: 1,
      sunset: 8,
      nets: 1,
      moves: 0.9,
      posts: [
        ['fence', 'rocks', 20, 60],
        ['gate', 'charge', 44, 230],
        ['tent', 'charge', 26, 60],
      ],
    },
    {
      goal: 'cull',
      harm: 0.75,
      sunset: 7,
      cull: 156,
      wave: 20,
      nets: 1,
      moves: 1,
      follows: true,
      posts: [
        ['pen', 'charge', 24, 400],
        ['tent', 'charge', 27, 400],
        ['barricade', 'charge', 24, 400],
      ],
    },
    {
      goal: 'chief',
      harm: 1.4,
      sunset: 9,
      flee: 8,
      nets: 1,
      moves: 0.5,
      fake: true,
      posts: [
        ['wall', 'rocks', 20, 70],
        ['chief', 'charge', 40, 230],
        ['pen', 'charge', 26, 70],
      ],
    },
    {
      goal: 'chief',
      harm: 1.35,
      sunset: 10,
      nets: 2,
      moves: 0.7,
      fake: true,
      power: true,
      posts: [
        ['ledge', 'rocks', 25, 90],
        ['chief', 'charge', 40, 310],
        ['tent', 'arrows', 22, 90],
      ],
    },
  ] as readonly NetRow[],
  beast: {
    grow: 0.65,
    /** Turns a squad is stuck, in the web over her limb or under the net she throws. */
    hold: 2,
    hurt: 0.5,
    /** Rounds before she spins another web, and how likely it is over what she holds up. */
    gap: 0,
    raised: 1,
    /** She throws a net every so many rounds, and sooner once she rages. */
    every: 2,
    rage: 1,
    /** Caught by the limb that wears her own web. */
    held: 38,
    /** His own net: pegs as on a stage, and what each of them takes from her. It never ends the fight. */
    power: { pegs: 2, each: { perfect: 14, ok: 8, miss: 0 } },
  },
} as const;
