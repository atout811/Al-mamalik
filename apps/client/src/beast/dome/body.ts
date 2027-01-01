/** The guardian of the dome: an old land tortoise whose shell is a dome. Its head comes down on the line, its feet stamp. */
import { grid, type Anatomy } from '../corridor/creature.ts';
import type { Poses } from '../turns/body.ts';

const K = 0.19;
const { at, part } = grid(K, 334, 600);
const still = { dx: 0, dy: 0, turn: 0, size: 1 } as const;
/** Heavy legs: they are lifted and put down, they do not wave. */
const POSES: Poses = {
  rest: still,
  shut: { dx: 9, dy: -2, turn: -12, size: 1 },
  wide: { dx: -7, dy: -2, turn: 20, size: 1.02 },
  limp: { dx: -6, dy: 9, turn: 30, size: 0.96 },
  lifted: { dx: -2, dy: -11, turn: 33, size: 1.1 },
  brace: { dx: -4, dy: -1, turn: 9, size: 1 },
  high: { dx: -2, dy: -12, turn: 44, size: 1.08 },
  drawn: { dx: -4, dy: -22, turn: 74, size: 1.16 },
  hit: { dx: 6, dy: 8, turn: -14, size: 1.24 },
  past: { dx: 10, dy: 10, turn: -24, size: 1.2 },
  off: { dx: -6, dy: -18, turn: 82, size: 1.1 },
  low: { dx: -6, dy: 6, turn: 14, size: 1.12 },
  hang: { dx: -5, dy: 8, turn: 26, size: 1 },
  reel: [
    { dx: -4, dy: 6, turn: 24, size: 1 },
    { dx: -4, dy: 8, turn: 32, size: 1 },
  ],
  dead: [
    { dx: -8, dy: 12, turn: 52, size: 1 },
    { dx: -8, dy: 14, turn: 60, size: 1 },
  ],
};
const HEAD = 300 * K;

export const TORTOISE: Anatomy = {
  art: 'dome',
  words: {
    names: { tail: 'راسها', claws: 'رجليها', belly: 'بطنها' },
    caught: { tail: 'مسكتوا راسها!', claws: 'رجليها سابت!', belly: 'بطنها مكشوفة!' },
    broken: { tail: 'راسها دخلت ومش طالعة!', claws: 'رجليها استخبت!', belly: 'بطنها اتكسرت!' },
    sting: 'الدايرة قفلت وراسها نازلة',
    claw: 'الدايرة قفلت ورجلها نازلة',
  },
  poses: POSES,
  tips: {
    rest: { x: -3, y: -42 },
    high: { x: 6, y: -64 },
    ready: { x: 0, y: -76 },
    dead: { x: 3, y: 68 },
  },
  order: ['arms', 'body', 'tail'],
  trunk: part(668, 908, 334, 600),
  lip: 680 / 908,
  sinks: 160,
  bob: 1,
  heart: at(334, 765),
  scar: 92,
  bulk: { x: 72, y: 92 },
  arms: {
    left: { ...part(307, 458, 216, 85), from: at(106, 648), mark: { x: -68 * K, y: 180 * K } },
    right: { ...part(314, 458, 90, 85), from: at(566, 648), mark: { x: 76 * K, y: 185 * K } },
  },
  chain: {
    from: at(334, 690),
    mouth: at(334, 612),
    link: { wide: 182 * K, last: 142 * K, gap: 7 },
    bend: (end, strike) => [
      { x: -2 + strike * 2, y: -6 - strike * 8 },
      { x: end.x + 3 * (1 - strike), y: end.y + 22 - strike * 86 },
    ],
  },
  head: {
    up: { ...part(308, 269, 154, 223), mid: { x: 0, y: -100 * K } },
    down: { ...part(280, 344, 140, 58, 1.05), tall: HEAD, mid: { x: 0, y: 150 * K } },
  },
  coats: {
    size: { tail: 34, claws: 32, belly: 46 },
    chain: [0.3, 0.58, 0.84],
    arms: {
      left: [
        { x: -18, y: 55 },
        { x: -12, y: 33 },
        { x: -6, y: 12 },
      ],
      right: [
        { x: 19, y: 55 },
        { x: 14, y: 33 },
        { x: 7, y: 12 },
      ],
    },
    middle: [
      { x: 0, y: 35 },
      { x: -16, y: 22 },
      { x: 16, y: 22 },
    ],
  },
  hides: true,
  slump: 17,
  gleam: { x: 66, y: -20 },
};
