/** The reaper of the last corridor: a hooded spirit that never touches the ground. Two sickles, and a lantern on a chain. */
import { grid, type Anatomy } from '../corridor/creature.ts';
import type { Poses } from '../turns/body.ts';

const K = 0.225;
const { at, part } = grid(K, 288, 486);
/** The arms are painted raised: drawn back over the hood, a blade falls outwards and down. */
const POSES: Poses = {
  rest: { dx: 0, dy: 0, turn: 0, size: 1 },
  shut: { dx: 2, dy: 6, turn: 30, size: 0.98 },
  wide: { dx: -3, dy: 0, turn: -26, size: 1.03 },
  limp: { dx: 0, dy: 8, turn: -118, size: 0.96 },
  lifted: { dx: 0, dy: -9, turn: 16, size: 1.18 },
  brace: { dx: 0, dy: -2, turn: -12, size: 1 },
  high: { dx: 0, dy: -8, turn: 14, size: 1.14 },
  drawn: { dx: 2, dy: -12, turn: 40, size: 1.24 },
  hit: { dx: 2, dy: 12, turn: -104, size: 1.46 },
  past: { dx: 4, dy: 12, turn: -152, size: 1.3 },
  off: { dx: 0, dy: -10, turn: 54, size: 1.12 },
  low: { dx: 0, dy: 6, turn: -84, size: 1.08 },
  hang: { dx: 0, dy: 6, turn: -96, size: 1 },
  reel: [
    { dx: 0, dy: 6, turn: -78, size: 1 },
    { dx: 0, dy: 6, turn: -92, size: 1 },
  ],
  dead: [
    { dx: 0, dy: 10, turn: -132, size: 1 },
    { dx: 0, dy: 10, turn: -140, size: 1 },
  ],
};
const LAMP = 46;

export const SPIRIT: Anatomy = {
  art: 'reaper',
  words: {
    names: { tail: 'فانوسها', claws: 'مناجلها', belly: 'قلبها' },
    caught: { tail: 'مسكتوا الفانوس!', claws: 'مناجلها سابت!', belly: 'قلبها مكشوف!' },
    broken: { tail: 'السلسلة اتقطعت!', claws: 'مناجلها طارت!', belly: 'قلبها اتكسر!' },
    sting: 'الدايرة قفلت والفانوس نازل',
    claw: 'الدايرة قفلت والمنجل نازل',
  },
  poses: POSES,
  tips: {
    rest: { x: 55, y: 2 },
    high: { x: 47, y: -40 },
    ready: { x: 40, y: -100 },
    dead: { x: 60, y: 44 },
  },
  order: ['arms', 'body', 'tail'],
  trunk: part(420, 908, 288, 486),
  sinks: 24,
  melts: true,
  bob: 4,
  heart: at(289, 252),
  scar: 54,
  bulk: { x: 48, y: 96 },
  arms: {
    left: { ...part(306, 458, 272, 238), from: at(177, 265), mark: { x: -176 * K, y: -158 * K } },
    right: { ...part(344, 458, 38, 247), from: at(368, 265), mark: { x: 208 * K, y: -162 * K } },
  },
  chain: {
    from: at(289, 274),
    link: { wide: 12, last: 11, gap: 12.5, edge: 0.5 },
    bend: (end, strike) => [
      { x: 10 + strike * 14, y: -10 - strike * 90 },
      { x: end.x - 22 * (1 - strike) + 10 * strike, y: end.y + 8 - strike * 88 },
    ],
  },
  head: {
    up: { wide: LAMP, joint: { x: 0.5, y: 47 / 546 }, mid: { x: 0, y: 46 } },
    down: {
      wide: LAMP * (344 / 308),
      joint: { x: 155 / 344, y: 48 / 547 },
      tall: LAMP * (490 / 308),
      mid: { x: 0, y: 44 },
    },
  },
  coats: {
    size: { tail: 32, claws: 30, belly: 42 },
    chain: [0.55, 0.78, 1],
    arms: {
      left: [
        { x: -44, y: -40 },
        { x: -37, y: -17 },
        { x: -18, y: 2 },
      ],
      right: [
        { x: 50, y: -40 },
        { x: 41, y: -17 },
        { x: 20, y: 2 },
      ],
    },
    middle: [
      { x: 0, y: -52 },
      { x: -4, y: -30 },
      { x: 4, y: -10 },
    ],
  },
  lunge: 64,
  gleam: { x: 40, y: -112 },
};
