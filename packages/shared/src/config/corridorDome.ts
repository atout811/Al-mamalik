/**
 * Numbers of the dome's corridor. One rule holds from the first stage to the beast: the dome closes over the place that
 * was struck last, and nothing goes in there, nor comes out. The numbers were measured with hands made of numbers.
 */
import type { StageRow } from './corridors.ts';

export interface DomeRow extends StageRow {
  /** The dome of a side that falls goes to the one in the middle. */
  readonly crowns?: boolean;
  /** A second dome walks from place to place by itself, for as long as all three stand. */
  readonly roams?: boolean;
}

export const DOME = {
  army: 100,
  squad: 33,
  /** Share of a squad that its own blow throws down when it rings on a dome. */
  ring: 0.3,
  stage: {
    grow: 0.35,
    crew: 1.67,
    deadly: 1.75,
  },
  stages: [
    {
      goal: 'door',
      harm: 1,
      sunset: 8,
      posts: [
        ['wall', 'rocks', 22, 110],
        ['gate', 'charge', 31, 140],
        ['wall', 'rocks', 22, 110],
      ],
    },
    {
      /** They gather where the dome is: the place he has just struck fills up again. */
      goal: 'cull',
      harm: 1,
      sunset: 6,
      cull: 85,
      wave: 14,
      posts: [
        ['ledge', 'rocks', 20, 400],
        ['barricade', 'charge', 20, 400],
        ['ledge', 'rocks', 20, 400],
      ],
    },
    {
      goal: 'chief',
      harm: 1.1,
      sunset: 10,
      flee: 8,
      crowns: true,
      posts: [
        ['pen', 'charge', 22, 60],
        ['chief', 'charge', 28, 145],
        ['tower', 'arrows', 22, 60],
      ],
    },
    {
      goal: 'chief',
      harm: 1.6,
      sunset: 11,
      roams: true,
      power: true,
      posts: [
        ['wall', 'rocks', 24, 120],
        ['chief', 'charge', 30, 135],
        ['tent', 'arrows', 24, 120],
      ],
    },
  ] as readonly DomeRow[],
  beast: {
    grow: 0.35,
    /** Once it rages it shuts itself in: so many blows break that dome, or one blow of its own that is held. */
    shut: 1,
  },
} as const;
