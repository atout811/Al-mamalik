import { describe, expect, it } from 'vitest';
import { placementProblem, relocateIllegalSquads } from './placement.ts';
import { simulateBattle } from './sim.ts';
import type { SimSide } from './types.ts';

describe('fort placement rule (only archers on a tower, nobody on a wall)', () => {
  const defender = (squads: SimSide['squads'], fortPieces: NonNullable<SimSide['fortPieces']>): SimSide => ({
    squads,
    fortPieces,
  });
  const arena = { terrain: 'plain', fortLevel: 3 } as const;
  const att = { squads: [{ unit: 'swordsman', size: 10, col: 0, row: 2 }] } as SimSide;

  it('rejects a squad on a wall', () => {
    const d = defender(
      [{ unit: 'swordsman', size: 10, col: 0, row: 1 }],
      [{ piece: 'wall', col: 0, row: 1 }],
    );
    expect(() => simulateBattle(att, d, arena, 1)).toThrow(/wall/);
  });
  it('rejects a non-archer on a tower and accepts an archer', () => {
    const tower = [{ piece: 'tower' as const, col: 1, row: 1 }];
    const bad = defender([{ unit: 'spearman', size: 10, col: 1, row: 1 }], tower);
    expect(() => simulateBattle(att, bad, arena, 1)).toThrow(/archers/);
    const good = defender([{ unit: 'archer', size: 10, col: 1, row: 1 }], tower);
    expect(() => simulateBattle(att, good, arena, 1)).not.toThrow();
  });
  it('relocates legacy squads deterministically with exact totals', () => {
    const squads = [
      { unit: 'spearman', size: 10, col: 0, row: 1 },
      { unit: 'swordsman', size: 12, col: 1, row: 1 },
      { unit: 'archer', size: 8, col: 1, row: 3 },
    ] as const;
    const pieces = [
      { piece: 'wall' as const, col: 0, row: 1 },
      { piece: 'tower' as const, col: 1, row: 1 },
    ];
    const out = relocateIllegalSquads(squads, pieces);
    expect(relocateIllegalSquads(squads, pieces)).toEqual(out);
    expect(placementProblem(out, pieces)).toBeNull();
    expect(out.map((s) => s.size)).toEqual([10, 12, 8]);
    expect(new Set(out.map((s) => `${s.col},${s.row}`)).size).toBe(3);
    expect(() => simulateBattle(att, { squads: out, fortPieces: pieces }, arena, 1)).not.toThrow();
  });
});
