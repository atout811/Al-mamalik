/**
 * Numbers of the reaper's corridor. One rule holds from its first stage to the beast: whoever falls gets up again a round
 * later, with whoever holds the place. Measured with hands made of numbers, not yet played by people.
 */
import type { StageRow } from './corridors.ts';

/** What this corridor adds to a stage. */
export interface ReaperRow extends StageRow {
  /** How many get up for each one who fell. */
  readonly rises: number;
  /** The risen do not stay at their post: they run to the middle. */
  readonly runs?: boolean;
}

export const REAPER = {
  squad: 33,
  /** No more of one squad than this get at a place at once: an army of a single kind has no easier way. */
  room: 28,
  stage: {
    grow: 0.5,
    crew: 1.67,
    deadly: 1.9,
    /** What each of the dead who get up on the player's side takes off the next post. */
    rush: 4,
    /** The player's own harvest: the share of a post's men who fall to it, and how sure each of its three strokes was. */
    reaps: 0.6,
    own: { perfect: 1, ok: 0.6, miss: 0 },
    /** So good a harvest keeps the post from striking this turn. */
    stops: 0.6,
  },
  stages: [
    {
      /** The rule by itself. */
      goal: 'door',
      harm: 0.75,
      sunset: 7,
      rises: 1,
      posts: [
        ['tower', 'arrows', 20, 61],
        ['gate', 'rocks', 26, 236],
        ['ledge', 'arrows', 20, 61],
      ],
    },
    {
      /** Only those who do not get up with them any more are counted. */
      goal: 'cull',
      harm: 0.8,
      sunset: 8,
      rises: 1,
      cull: 68,
      posts: [
        ['fence', 'rocks', 20, 104],
        ['tent', 'charge', 22, 134],
        ['tower', 'arrows', 20, 94],
      ],
    },
    {
      /** The risen run to their chief, and he is about to ride away. */
      goal: 'chief',
      harm: 0.7,
      sunset: 9,
      flee: 8,
      rises: 1,
      runs: true,
      posts: [
        ['pen', 'charge', 18, 44],
        ['chief', 'arrows', 24, 215],
        ['barricade', 'charge', 18, 44],
      ],
    },
    {
      /** Three get up for every two who fell. One harvest is his own. */
      goal: 'chief',
      harm: 0.82,
      sunset: 9,
      rises: 1.5,
      power: true,
      posts: [
        ['wall', 'rocks', 26, 69],
        ['chief', 'charge', 28, 452],
        ['tent', 'arrows', 26, 69],
      ],
    },
  ] as readonly ReaperRow[],
  beast: {
    grow: 0.3,
    /** The dead who stand before the limb she holds up, and the most there is room for. */
    guard: 17,
    most: 30,
    /** How many of them a full squad with a perfect hand fells, and what each who still stands keeps off her. */
    fells: { sanad: 13, sakhr: 13, haddam: 14, barq: 15, balsam: 0, shoela: 15, watar: 15 },
    cover: 0.05,
    /** How much more of his men fall to her blow for each of them. */
    joins: 0.035,
    /** What each of the dead does to her when they get up with him. */
    turns: 5,
    /** So many more she wakes after every round. */
    wakes: 7,
    /** Her own harvest wakes so many more. */
    harvest: 8,
    /** The player's own harvest, once: besides her guard it counts for so many of the dead. */
    power: { each: 8, quality: { perfect: 1, ok: 0.6, miss: 0 }, stops: 2 },
  },
} as const;
