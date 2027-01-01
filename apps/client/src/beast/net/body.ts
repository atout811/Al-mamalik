/** The plant at the end of the traps: its roots are the net, and each of its three mouths is a trap that shuts. */
import { grid, type Anatomy } from '../corridor/creature.ts';
import type { Poses } from '../turns/body.ts';

const K = 0.166;
const { at, part } = grid(K, 460, 290);
const VINE = 1.3;
/** The vines are painted raised, and bite outwards and down. */
const POSES: Poses = {
  rest: { dx: 0, dy: 0, turn: -26, size: 1 },
  shut: { dx: 0, dy: 2, turn: -2, size: 0.98 },
  wide: { dx: 0, dy: 0, turn: -48, size: 1.04 },
  limp: { dx: 0, dy: 4, turn: -104, size: 0.94 },
  lifted: { dx: 0, dy: -6, turn: -16, size: 1.26 },
  brace: { dx: 0, dy: 0, turn: -40, size: 1 },
  high: { dx: 0, dy: -4, turn: -6, size: 1.14 },
  drawn: { dx: 2, dy: -8, turn: 20, size: 1.24 },
  hit: { dx: 2, dy: 8, turn: -126, size: 1.4 },
  past: { dx: 4, dy: 8, turn: -162, size: 1.3 },
  off: { dx: 0, dy: -6, turn: 34, size: 1.1 },
  low: { dx: 0, dy: 4, turn: -76, size: 1.14 },
  hang: { dx: 0, dy: 4, turn: -72, size: 1 },
  reel: [
    { dx: 0, dy: 4, turn: -58, size: 1 },
    { dx: 0, dy: 4, turn: -70, size: 1 },
  ],
  dead: [
    { dx: 0, dy: 8, turn: -104, size: 0.95 },
    { dx: 0, dy: 8, turn: -112, size: 0.95 },
  ],
};
const MOUTH = 110;
/** So much of its own measure to a pixel of the mouth. */
const M = MOUTH / 488;

export const PLANT: Anatomy = {
  art: 'net',
  words: {
    names: { tail: 'بقها', claws: 'فروعها', belly: 'البصلة' },
    caught: { tail: 'مسكتوا بقها!', claws: 'فروعها سابت!', belly: 'البصلة مكشوفة!' },
    broken: { tail: 'ساقها اتقطعت!', claws: 'فروعها طارت!', belly: 'البصلة اتكسرت!' },
    sting: 'الدايرة قفلت وبقها نازل',
    claw: 'الدايرة قفلت والفرع نازل',
  },
  poses: POSES,
  tips: {
    rest: { x: -2, y: -42 },
    high: { x: 8, y: -56 },
    ready: { x: 0, y: -74 },
    dead: { x: 62, y: 62 },
  },
  order: ['tail', 'arms', 'body'],
  trunk: part(908, 834, 460, 290),
  sinks: 130,
  bob: 0.8,
  heart: at(460, 196),
  scar: 56,
  bulk: { x: 60, y: 66 },
  arms: {
    left: {
      ...part(340, 458, 313, 418, VINE),
      from: at(372, 290),
      mark: { x: -199 * K * VINE, y: -279 * K * VINE },
    },
    right: {
      ...part(336, 458, 25, 422, VINE),
      from: at(546, 290),
      mark: { x: 202 * K * VINE, y: -283 * K * VINE },
    },
  },
  chain: {
    from: at(463, 150),
    link: { wide: 24, last: 19, gap: 7.5 },
    bend: (end, strike) => [
      { x: -12 - strike * 6, y: -36 - strike * 76 },
      { x: end.x + 8 * (1 - strike), y: end.y + 12 - strike * 96 },
    ],
  },
  head: {
    up: { wide: MOUTH, joint: { x: 0.5, y: 0.863 }, mid: { x: 0, y: -185 * M } },
    down: { wide: MOUTH, joint: { x: 0.5, y: 43 / 495 }, tall: 440 * M, mid: { x: 0, y: 250 * M } },
    shuts: true,
  },
  coats: {
    size: { tail: 34, claws: 30, belly: 38 },
    chain: [0.3, 0.66, 1],
    arms: {
      left: [
        { x: -36, y: -50 },
        { x: -27, y: -22 },
        { x: -12, y: -3 },
      ],
      right: [
        { x: 36, y: -50 },
        { x: 27, y: -22 },
        { x: 12, y: -3 },
      ],
    },
    middle: [
      { x: 0, y: -14 },
      { x: -11, y: 4 },
      { x: 11, y: 4 },
    ],
  },
  gleam: { x: 58, y: -62 },
};
