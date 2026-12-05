import { describe, expect, it } from 'vitest';
import { BATTLE_SIM, SIM_UNITS } from '../config/battleSim.ts';
import { normalizeSquads, simulateNormalizedBattle } from './normalize.ts';
import { DUMMY_ARMIES, DUMMY_IDS } from '../config/arena.ts';
import { SAMPLE_FORMATION } from './replay.ts';
import { simulateBattle } from './sim.ts';
import type { SimSide } from './types.ts';

const stack: SimSide = {
  squads: [
    { unit: 'swordsman', size: 60, col: 0, row: 0 },
    { unit: 'swordsman', size: 60, col: 0, row: 4 },
  ],
};
const distributed: SimSide = {
  squads: [
    ...Array.from({ length: 5 }, (_, row) => ({ unit: 'swordsman' as const, size: 15, col: 0, row })),
    ...[1, 2, 3].map((row) => ({ unit: 'swordsman' as const, size: 15, col: 1, row })),
  ],
};
const counts = (side: SimSide) =>
  SIM_UNITS.map((unit) => side.squads.filter((s) => s.unit === unit).reduce((n, s) => n + s.size, 0));

describe('experimental squad normalization', () => {
  it('gives equal armies the same number and size of squads irrespective of stacking', () => {
    const a = normalizeSquads(stack, 8);
    const b = normalizeSquads(distributed, 8);
    expect(a.squads).toHaveLength(8);
    expect(a.squads.map((s) => s.size)).toEqual(b.squads.map((s) => s.size));
    expect(counts(a)).toEqual(counts(stack));
    expect(new Set(a.squads.map((s) => `${s.col},${s.row}`)).size).toBe(8);
    expect(a.squads).toContainEqual({ unit: 'swordsman', size: 15, col: 0, row: 4 });
  });
  it('preserves troop counts, explicit reserves, and fort pieces with overflow', () => {
    const side: SimSide = {
      squads: [...stack.squads, { unit: 'archer', size: 31, col: null, row: null }],
      fortPieces: [{ piece: 'fence', col: 0, row: 2 }],
    };
    const a = normalizeSquads(side, 6);
    expect(counts(a)).toEqual(counts(side));
    expect(a.squads.filter((s) => s.col !== null)).toHaveLength(6);
    expect(a.squads.filter((s) => s.unit === 'archer').every((s) => s.col === null)).toBe(true);
    expect(a.fortPieces).toEqual(side.fortPieces);
    expect(a.squads.every((s) => s.size <= 15)).toBe(true);
  });
  it('produces deterministic, versioned dev replays against every existing dummy army', () => {
    for (const key of DUMMY_IDS) {
      const d = DUMMY_ARMIES[key];
      const arena = { terrain: 'plain' as const, fortLevel: d.fortLevel };
      const a = simulateNormalizedBattle(SAMPLE_FORMATION, d.side, arena, 1);
      expect(a.log.sim_version).toBe(BATTLE_SIM.simVersion + 1);
      expect(a).toEqual(simulateNormalizedBattle(SAMPLE_FORMATION, d.side, arena, 1));
      expect(a.log.summary).toEqual(a.result);
    }
  });
  it('rejects malformed coordinates instead of dropping troops', () => {
    expect(() => normalizeSquads({ squads: [{ unit: 'archer', size: 12, col: 0, row: null }] }, 8)).toThrow(
      RangeError,
    );
    expect(() => normalizeSquads({ squads: [{ unit: 'archer', size: 12, col: 9, row: 0 }] }, 8)).toThrow(
      RangeError,
    );
  });
  it('accounts for overflow reserves in the battle summary', () => {
    const a = normalizeSquads(
      {
        squads: Array.from({ length: 8 }, (_, i) => ({
          unit: 'swordsman' as const,
          size: 60,
          col: Math.floor(i / 5),
          row: i % 5,
        })),
      },
      8,
    );
    expect(a.squads).toHaveLength(32);
    expect(a.squads.filter((s) => s.col === null)).toHaveLength(24);
    const { result } = simulateBattle(a, normalizeSquads(distributed, 8), { terrain: 'plain' }, 42, {
      ...BATTLE_SIM,
      maxSquads: 40,
    });
    expect(result.attacker.start.swordsman).toBe(480);
    expect(
      result.attacker.remaining.swordsman + result.attacker.fled.swordsman + result.attacker.lost.swordsman,
    ).toBe(480);
  });

  it('does not reproduce the guaranteed stack win across common seeds', () => {
    const a = normalizeSquads(stack, 8);
    const b = normalizeSquads(distributed, 8);
    let wins = 0;
    for (let i = 0; i < 100; i++) {
      const { result } = simulateBattle(a, b, { terrain: 'plain' }, i, { ...BATTLE_SIM, maxSquads: 40 });
      wins += Number(result.winner === 'attacker');
    }
    expect(wins).toBeGreaterThan(10);
    expect(wins).toBeLessThan(90);
  });
});

describe('normalization respects orders and fort cells', () => {
  it('keeps the order of a merged stack and never puts a squad on a wall or a non-archer on a tower', () => {
    const side: SimSide = {
      squads: [
        { unit: 'swordsman', size: 60, col: 0, row: 0, order: 'hold' },
        { unit: 'swordsman', size: 60, col: 0, row: 2 },
        { unit: 'spearman', size: 30, col: 1, row: 2 },
        { unit: 'archer', size: 15, col: 1, row: 3 },
      ],
      fortPieces: [
        { piece: 'wall', col: 0, row: 2 },
        { piece: 'tower', col: 1, row: 2 },
        { piece: 'tower', col: 1, row: 3 },
      ],
    };
    const a = normalizeSquads(side, 8);
    expect(counts(a)).toEqual(counts(side));
    expect(a.squads.find((s) => s.unit === 'swordsman')?.order).toBe('hold');
    for (const s of a.squads) {
      if (s.col === null) continue;
      const piece = side.fortPieces?.find((p) => p.col === s.col && p.row === s.row)?.piece;
      expect(piece === 'wall' || (piece === 'tower' && s.unit !== 'archer')).toBe(false);
    }
  });
});
