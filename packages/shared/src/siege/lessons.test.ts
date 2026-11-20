import { describe, expect, it } from 'vitest';
import { attackerHints, defenderLessons, rematchLines, sideOfCell, siegeHeat } from './lessons.ts';
import { garrisonOf, layoutOf } from './scenarios.ts';
import { simulateBattleV2 } from './sim.ts';
import type { AttackPlanV2 } from './types.ts';

const plains = { terrain: 'plains' } as const;
const good = garrisonOf({ archer: 16 }, { spearman: 8 }, { swordsman: 16 });
const army = { catapult: 3, ram: 2, ladders: 2, spearman: 15, swordsman: 15, archer: 10 };
const plan: AttackPlanV2 = {
  side: 'N',
  targetPriority: 'weakest_wall',
  waves: [
    ['catapult', 'ram', 'ladders'],
    ['spearman', 'swordsman', 'archer'],
  ],
};
const fall = simulateBattleV2(army, plan, layoutOf('keep'), good, plains, 'lessons').log;
const lazy = simulateBattleV2(
  { spearman: 30, swordsman: 30 },
  {},
  layoutOf('keep'),
  good,
  plains,
  'lessons',
).log;

describe('learning loop', () => {
  it('sideOfCell maps cells to the nearest edge', () => {
    expect(sideOfCell(9, 0)).toBe('N');
    expect(sideOfCell(19, 9)).toBe('E');
    expect(sideOfCell(2, 19)).toBe('S');
    expect(sideOfCell(0, 8)).toBe('W');
  });

  it('is deterministic and pure', () => {
    expect(defenderLessons(fall)).toEqual(defenderLessons(fall));
    expect(siegeHeat(fall)).toEqual(siegeHeat(fall));
  });

  it('a breach gives a lesson focused on the fallen piece', () => {
    expect(fall.outcome).toBe('attacker_won');
    const lessons = defenderLessons(fall);
    expect(lessons.length).toBeGreaterThan(0);
    expect(lessons.length).toBeLessThanOrEqual(3);
    expect(lessons[0]?.id).toBe('breach');
    const b = fall.events.find((e) => e.type === 'breach');
    expect(lessons[0]?.focus).toEqual({ col: b?.col, row: b?.row });
    expect(lessons.every((l) => l.textAr.length > 0)).toBe(true);
  });

  it('a held defence still gets one lesson', () => {
    expect(lazy.outcome).toBe('defender_won');
    expect(defenderLessons(lazy).length).toBeGreaterThan(0);
    expect(defenderLessons(lazy).some((l) => l.id === 'breach')).toBe(false);
  });

  it('heat counts breaches and grows with time', () => {
    const heat = siegeHeat(fall);
    expect(heat.filter((c) => c.breached).length).toBe(fall.events.filter((e) => e.type === 'breach').length);
    const half = siegeHeat(fall, Math.floor(fall.endTick / 2));
    const sum = (h: typeof heat) => h.reduce((n, c) => n + c.wallDamage + c.towerDamage + c.trapDamage, 0);
    expect(sum(half)).toBeLessThanOrEqual(sum(heat));
    expect(siegeHeat(fall, -1)).toEqual([]);
  });

  it('attacker hints: lost army gets advice, winner gets a short note', () => {
    const hints = attackerHints(lazy);
    expect(hints.length).toBeGreaterThan(0);
    expect(hints.length).toBeLessThanOrEqual(4);
    expect(hints.join(' ')).toContain('معدات حصار');
    expect(attackerHints(fall)[0]).toContain('نجحت');
  });

  it('describes lost squads without claiming the entire army was wiped when troops survived', () => {
    const frontal = simulateBattleV2(
      army,
      { ...plan, side: 'S', targetPriority: 'gate' },
      layoutOf('keep'),
      good,
      plains,
      'seed-0',
    ).log;

    expect(frontal.ending).toBe('time_up');
    expect(Object.values(frontal.attackerAfter).some((n) => n > 0)).toBe(true);
    expect(attackerHints(frontal).join(' ')).toContain('خسرت فرق');
    expect(attackerHints(lazy).join(' ')).toContain('الجيش اتباد');
  });

  it('rematch lines compare the two outcomes', () => {
    const lines = rematchLines(fall, lazy);
    expect(lines).toHaveLength(3);
    expect(lines[2]).toContain('التعديل نفع');
  });
});
