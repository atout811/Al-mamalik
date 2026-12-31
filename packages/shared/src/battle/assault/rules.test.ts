import { describe, expect, it } from 'vitest';
import { ASSAULT_RETREAT } from '../../config/assault.ts';
import { duel, fight, HABITS } from './bots.ts';
import { cellAt, centre } from './nav.ts';
import { CAMP_IDS, CAMPS, campPlan, draw, fair, FLAG_CELL } from './plan.ts';
import {
  drop as dropCard,
  dropAt,
  HAND,
  menHome,
  menIn,
  menLeft,
  muster,
  mySquad,
  outcome,
  preview,
  random,
  retreat,
  skill as fire,
  start,
  step,
  strays,
  type Battle,
  type Kind,
} from './rules.ts';

/** The cards of the usual army come in this order, one of each. */
const card = (kind: Kind) => HAND.indexOf(kind);
const drop = (b: Battle, kind: Kind, p: { x: number; y: number }) => dropCard(b, card(kind), p);
const skill = (b: Battle, kind: Kind) => fire(b, card(kind));

const run = (b: Battle, ms: number) => {
  for (const end = b.t + ms; b.t < end && b.won === null;) step(b);
};
const POSTS = ['m.w.f..', '.s.h.pb'];
/** Bare land but for these rows, the nearest to the flag first; the guards stand by the flag. */
const land = (...rows: string[]) => draw('stay', ['...F...', '.......', ...POSTS, ...rows]);
/** Nobody guards it: only the walls are in the way. */
const empty = (...rows: string[]) => {
  const b = start(duel(land(...rows)), 1);
  for (const s of b.squads) s.hp = 1;
  b.squads.splice(0, 6);
  return b;
};
const alone = (b: Battle, kind: Kind, x: number) => {
  drop(b, kind, { x, y: 20 });
  // Squads are looked up by their own number.
  Object.assign(b.squads[b.squads.length - 1] ?? {}, { id: b.squads.length - 1 });
};

describe('assault', () => {
  it('gives the same battle for the same plan and the same touches', () => {
    const habit = HABITS['bait right'];
    if (!habit) throw new Error('no habit');
    expect(fight(duel(CAMPS.gate), 9, habit)).toEqual(fight(duel(CAMPS.gate), 9, habit));
  });

  it('the camps use the pieces an owner has, and no more', () => {
    for (const id of CAMP_IDS)
      for (let seed = 1; seed < 20; seed++)
        expect([id, fair(campPlan(id, random(seed)))]).toEqual([id, true]);
    expect(fair({ ...CAMPS.gate, walls: [...CAMPS.gate.walls, 21, 22, 23] })).toBe(false);
    expect(fair({ ...CAMPS.gate, tower: FLAG_CELL - 1 })).toBe(false);
    expect(fair({ ...CAMPS.gate, tower: CAMPS.gate.guards.cavalry })).toBe(false);
  });

  it('squads walk round a wall that has a way, and break one that has none', () => {
    const open = start(duel(land('....T..', '#####..', '.......', '.......')), 1);
    expect(preview(open, 'archer', { x: 7, y: 20 }).goal).not.toBe('wall');
    const shut = start(duel(land('....T..', '.......', '#######', '.......')), 1);
    expect(preview(shut, 'archer', { x: 7, y: 20 }).goal).toBe('wall');
    drop(shut, 'archer', { x: 7, y: 20 });
    run(shut, 20_000);
    expect(shut.walls.filter((w) => w.down)).toHaveLength(1);
  });

  it('nobody walks through what stands', () => {
    for (const id of CAMP_IDS) {
      const b = start(duel(CAMPS[id]), 3);
      (['swordsman', 'shieldbearer', 'cavalry'] as const).forEach((k, i) => {
        while (!drop(b, k, { x: 20 + i * 30, y: 20 })) step(b);
      });
      while (b.won === null && b.t < 60_000) {
        step(b);
        const solid = new Set(b.walls.filter((w) => !w.down).map((w) => w.at));
        for (const s of b.squads) if (s.hp > 0) expect(solid.has(cellAt(s))).toBe(false);
      }
    }
  });

  it('drops only at the edge, until the gate is taken', () => {
    const b = start(duel(CAMPS.gate), 1);
    const behind = { x: centre(CAMPS.gate.gate ?? 0).x, y: centre(CAMPS.gate.gate ?? 0).y + 15 };
    expect(dropAt(b, behind).y).toBeLessThan(30);
    b.gate.open = true;
    expect(dropAt(b, behind).y).toBeGreaterThan(centre(CAMPS.gate.gate ?? 0).y);
  });

  it('shows the way without touching the battle', () => {
    const b = start(duel(CAMPS.gate), 1);
    const before = structuredClone(b);
    preview(b, 'swordsman', { x: 25, y: 20 });
    expect(b).toEqual(before);
  });

  it('a skill is fired once, and kept when there is nothing for it', () => {
    const b = start(duel(land('....T..', '.......', '#######', '.......')), 1);
    expect(skill(b, 'swordsman')).toBe(false);
    drop(b, 'swordsman', { x: 50, y: 10 });
    expect([skill(b, 'swordsman'), mySquad(b, card('swordsman'))?.used]).toEqual([false, false]);
    run(b, 5000);
    expect(skill(b, 'swordsman')).toBe(true);
    expect(b.walls.filter((w) => w.down)).toHaveLength(1);
    expect(skill(b, 'swordsman')).toBe(false);
  });

  it('an empty land is taken, whatever the walls', () => {
    const b = empty('....T..', '#######', '...G...', '.......');
    alone(b, 'halberdier', 50);
    while (b.won === null) step(b);
    expect(b.won).toBe(true);
  });

  it('going home without the land costs a fifth of all who still stand, however the battle ended', () => {
    const b = start(duel(CAMPS.both), 1);
    drop(b, 'shieldbearer', { x: 25, y: 20 });
    run(b, 2000);
    retreat(b);
    expect([b.won, menHome(b)]).toEqual([false, 96]);
    expect(menLeft(b)).toBe(96 - 20);
    expect(menIn(outcome(b).lost.attacker)).toBe(20);
    // Every kind pays its share.
    expect(Object.keys(strays(b))).toHaveLength(6);
    // Waiting for the clock is no way around it, and one man alone may fall.
    const idle = start(duel(CAMPS.both), 1);
    while (idle.won === null) step(idle);
    expect(menLeft(idle)).toBe(76);
    const one = start(duel(CAMPS.both, { archer: 1 }), 1);
    retreat(one);
    expect(outcome(one).lost.attacker).toEqual({ archer: 1 });
  });

  it('a won battle has no way home to pay for, and a lost one never takes more men than there were', () => {
    for (const habit of Object.values(HABITS)) {
      const b = fight(duel(CAMPS.flag), 3, habit);
      const dead = menIn(outcome(b).lost.attacker);
      if (b.won) expect(dead).toBe(96 - menHome(b));
      else expect(dead).toBe(96 - menHome(b) + Math.ceil(menHome(b) * ASSAULT_RETREAT));
      expect(dead).toBeLessThanOrEqual(96);
    }
  });

  it('any army becomes squads, and nobody is lost on the way', () => {
    for (const army of [
      { archer: 100 },
      { shieldbearer: 1 },
      { shieldbearer: 3, archer: 90, hakim: 2 },
      { cavalry: 20 },
    ]) {
      const squads = muster(army);
      expect(squads.reduce((n, s) => n + s.men, 0)).toBe(menIn(army));
      expect(squads.length).toBeLessThanOrEqual(7);
      expect(squads.every((s) => s.men > 0)).toBe(true);
    }
    expect(muster({ archer: 100 })).toHaveLength(7);
  });

  it('squads of one kind do not stand in one another or in a wall', () => {
    for (const id of CAMP_IDS) {
      const b = start(duel(CAMPS[id], { shieldbearer: 50 }, { archer: 100 }), 1);
      const cells = b.squads.map(cellAt);
      expect(new Set(cells).size).toBe(7);
      expect(cells.some((c) => CAMPS[id].walls.includes(c))).toBe(false);
    }
  });

  it('half an army does not take the land by any habit, and most of one may', () => {
    const best = (men: number) =>
      Math.max(
        ...Object.values(HABITS).map((habit) => {
          const each = Math.round(men / 6);
          const army = {
            shieldbearer: each,
            swordsman: each,
            archer: each,
            halberdier: each,
            cavalry: each,
            hakim: each,
          };
          return Array.from({ length: 4 }, (_, i) => fight(duel(CAMPS.gate, army), i + 1, habit)).filter(
            (b) => b.won,
          ).length;
        }),
      );
    expect(best(48)).toBeLessThanOrEqual(1);
    expect(best(78)).toBeGreaterThanOrEqual(2);
  });

  it('where the walls and the men stand decides which attack works', () => {
    const wins = (id: (typeof CAMP_IDS)[number], name: string): number => {
      const habit = HABITS[name];
      if (!habit) throw new Error(name);
      return Array.from({ length: 8 }, (_, i) => fight(duel(CAMPS[id]), i + 1, habit)).filter((b) => b.won)
        .length;
    };
    // The same attack takes one land and breaks on another.
    expect(wins('both', 'bait right')).toBeGreaterThanOrEqual(7);
    expect(wins('gate', 'bait right')).toBeLessThanOrEqual(1);
    expect(wins('flag', 'bait right')).toBeLessThanOrEqual(3);
    expect(wins('gate', 'bait left')).toBeGreaterThanOrEqual(7);
  });
});
