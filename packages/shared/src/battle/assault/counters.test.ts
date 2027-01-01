import { describe, expect, it } from 'vitest';
import { ASSAULT_COUNTERS } from '../../config/assault.ts';
import { duel } from './bots.ts';
import { draw } from './plan.ts';
import { drop, HAND, start, step, type Battle, type Kind } from './rules.ts';

const BARE = draw('run', ['...F...', '.......', 'm.w.f..', '.s.h.pb']);
/** One full squad. */
const MEN = 16;

const share = (b: Battle, mine: boolean): number => {
  const side = b.squads.filter((s) => s.mine === mine);
  return side.reduce((n, s) => n + Math.max(0, s.hp), 0) / side.reduce((n, s) => n + s.max, 0);
};

/** What is left of the attackers less what is left of the guards, -1 to 1. */
function clash(attack: Kind, defend: Kind, seed: number): number {
  const b = start(duel(BARE, { [attack]: MEN }, { [defend]: MEN }), seed);
  drop(b, 0, { x: 50, y: 30 });
  while (b.won === null) step(b);
  return share(b, true) - share(b, false);
}

/** Each side attacks once, so the place and the first move cancel out. */
const edge = (a: Kind, b: Kind): number =>
  [1, 2].reduce((n, seed) => n + clash(a, b, seed) - clash(b, a, seed), 0) / 4;

describe('who beats whom in the assault', () => {
  it.each(HAND)('%s does what the player reads', (kind) => {
    for (const other of ASSAULT_COUNTERS[kind].beats)
      expect([other, edge(kind, other) > 0.25]).toEqual([other, true]);
    for (const other of ASSAULT_COUNTERS[kind].losesTo)
      expect([other, edge(kind, other) < -0.25]).toEqual([other, true]);
  });
});
