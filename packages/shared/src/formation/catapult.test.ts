import { describe, expect, it } from 'vitest';
import { TRAIN_UNITS } from '../config/training.ts';
import { planTrain } from '../training/training.ts';
import { autoFormation, validateFormation } from './formation.ts';

describe('catapult in formations and training (Combat V2)', () => {
  it('auto formation puts catapults in the back column, 5 per squad, never on a wall or tower', () => {
    const cells = autoFormation({ spearman: 20, swordsman: 15, archer: 15, catapult: 10 }, 0, 'attack');
    const cats = cells.filter((c) => c.unit === 'catapult');
    expect(cats.map((c) => c.size)).toEqual([5, 5]);
    for (const c of cats) expect(c.col).toBe(2);
    expect(cells.reduce((n, c) => n + (c.unit === 'catapult' ? c.size : 0), 0)).toBe(10);
  });

  it('without catapults the auto formation is unchanged', () => {
    const g = { levy: 20, spearman: 20, swordsman: 15, archer: 15, healer: 8 };
    expect(autoFormation(g, 2)).toEqual(autoFormation({ ...g, catapult: 0 }, 2));
    expect(autoFormation(g, 2).some((c) => c.unit === 'catapult')).toBe(false);
  });

  it('a catapult squad is at most 5 men and needs real troops', () => {
    const big = [{ unit: 'catapult' as const, size: 6, col: 2, row: 2 }];
    expect(validateFormation({ kind: 'attack', cells: big, available: { catapult: 6 } })).toBe(
      'formation_bad_size',
    );
    const ok = [{ unit: 'catapult' as const, size: 5, col: 2, row: 2 }];
    expect(validateFormation({ kind: 'attack', cells: ok, available: { catapult: 5 } })).toBeNull();
    expect(validateFormation({ kind: 'attack', cells: ok, available: {} })).toBe(
      'formation_not_enough_troops',
    );
    const onTower = validateFormation({
      kind: 'defence',
      cells: ok,
      fortPieces: [{ piece: 'tower', col: 2, row: 2 }],
      available: { catapult: 5 },
      fortLevel: 3,
    });
    expect(onTower).toBe('formation_bad_placement');
  });

  it('only a Combat V2 season may train it; a batch of 5 costs about a 15-man archer squad', () => {
    const req = {
      regionOwned: true,
      barracksLevel: 3,
      unit: 'catapult',
      count: 5,
      running: false,
      waiting: 0,
    };
    expect(planTrain(req)).toEqual({ ok: false, error: 'unit_unavailable' });
    expect(planTrain({ ...req, combatV2: false })).toEqual({ ok: false, error: 'unit_unavailable' });
    const plan = planTrain({ ...req, combatV2: true });
    expect(plan).toMatchObject({ ok: true, unit: 'catapult', count: 5 });
    const total = (u: 'archer' | 'catapult', n: number) =>
      Object.values(TRAIN_UNITS[u].cost).reduce((a, b) => a + (b ?? 0), 0) * n;
    expect(total('catapult', 5) / total('archer', 15)).toBeGreaterThan(0.9);
    expect(total('catapult', 5) / total('archer', 15)).toBeLessThan(1.1);
    expect(TRAIN_UNITS.catapult.seconds * 5).toBe(TRAIN_UNITS.archer.seconds * 15);
    expect(TRAIN_UNITS.catapult.upkeep.food * 5).toBe(TRAIN_UNITS.archer.upkeep.food * 15);
    expect(TRAIN_UNITS.catapult.upkeep.gold * 5).toBe(TRAIN_UNITS.archer.upkeep.gold * 15);
  });
});
