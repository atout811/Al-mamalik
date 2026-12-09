import { describe, expect, it } from 'vitest';
import { ARENA } from '../config/arena.ts';
import { AUTO_TEMPLATE, FORMATION, squadMaxFor } from '../config/formation.ts';
import { simulateBattle } from '../battle/sim.ts';
import {
  autoFormation,
  boardSquadCap,
  expandTemplate,
  fairSplit,
  fitFortPieces,
  fitToGarrison,
  formationCounts,
  formationToSimSide,
  placeFortPieces,
  templateFromFormation,
  unassigned,
  withLeftoverReserves,
  validateFormation,
  validateTemplate,
  type FormationCell,
} from './formation.ts';

const sq = (unit: FormationCell['unit'], size: number, col: number | null, row: number | null) => ({
  unit,
  size,
  col,
  row,
});

describe('boardSquadCap', () => {
  it('gives the defender 6 to 8 squads by fort level, the attacker 8', () => {
    expect([0, 1, 2, 3].map((l) => boardSquadCap('defence', l))).toEqual([6, 6, 7, 8]);
    expect(boardSquadCap('defence', 9)).toBe(8);
    expect(boardSquadCap('attack')).toBe(8);
  });
  it('matches the training arena squad cap', () => {
    expect(FORMATION.squadMax).toBe(ARENA.trainingSquadMax);
  });
});

describe('validateFormation', () => {
  const garrison = { levy: 100, archer: 40 };
  const ok = {
    kind: 'defence' as const,
    cells: [sq('levy', 30, 0, 0), sq('levy', 30, 0, 1), sq('archer', 20, 1, 1), sq('levy', 20, null, null)],
    available: garrison,
    fortLevel: 1,
  };
  it('accepts a good formation, reserves included', () => {
    expect(validateFormation(ok)).toBeNull();
    expect(validateFormation({ ...ok, cells: [] })).toBeNull();
  });
  it('refuses too many squads, shared cells, off-board cells and half-null cells', () => {
    const nine = Array.from({ length: 9 }, () => sq('levy', 5, null, null));
    expect(validateFormation({ ...ok, cells: nine })).toBe('formation_too_many_squads');
    expect(validateFormation({ ...ok, cells: [sq('levy', 10, 0, 0), sq('levy', 10, 0, 0)] })).toBe(
      'formation_bad_cell',
    );
    expect(validateFormation({ ...ok, cells: [sq('levy', 10, 3, 0)] })).toBe('formation_bad_cell');
    expect(validateFormation({ ...ok, cells: [sq('levy', 10, 0, null)] })).toBe('formation_bad_cell');
  });
  it('caps the board by fort level', () => {
    const seven = [0, 1, 2, 3, 4]
      .map((r) => sq('levy', 10, 0, r))
      .concat([sq('levy', 10, 1, 0), sq('levy', 10, 1, 1)]);
    expect(validateFormation({ ...ok, cells: seven, fortLevel: 1 })).toBe('formation_board_full');
    expect(validateFormation({ ...ok, cells: seven, fortLevel: 2 })).toBeNull();
    expect(validateFormation({ ...ok, kind: 'attack', cells: seven })).toBeNull();
  });
  it('checks sizes and troops', () => {
    // Under 5 only as the last few of a unit: every other squad of that unit must be full.
    expect(validateFormation({ ...ok, cells: [sq('levy', 4, 0, 0)] })).toBeNull();
    expect(validateFormation({ ...ok, cells: [sq('levy', 4, 0, 0), sq('levy', 60, 0, 1)] })).toBeNull();
    expect(validateFormation({ ...ok, cells: [sq('levy', 4, 0, 0), sq('levy', 10, 0, 1)] })).toBe(
      'formation_bad_size',
    );
    expect(validateFormation({ ...ok, cells: [sq('levy', 0, 0, 0)] })).toBe('formation_bad_size');
    expect(validateFormation({ ...ok, cells: [sq('levy', 61, 0, 0)] })).toBe('formation_bad_size');
    expect(validateFormation({ ...ok, cells: [sq('archer', 41, 0, 0)] })).toBe('formation_not_enough_troops');
    expect(validateFormation({ ...ok, cells: [sq('archer', 30, 0, 0), sq('archer', 20, 0, 1)] })).toBe(
      'formation_not_enough_troops',
    );
    expect(validateFormation({ ...ok, cells: [sq('healer', 5, 0, 0)] })).toBe('formation_not_enough_troops');
  });
  it('needs one board squad to attack', () => {
    expect(validateFormation({ ...ok, kind: 'attack', cells: [sq('levy', 10, null, null)] })).toBe(
      'formation_empty',
    );
  });
  it('checks fort pieces: allowance, columns, one per cell, defence only', () => {
    const fence = (col: number, row: number) => ({ piece: 'fence' as const, col, row });
    expect(validateFormation({ ...ok, fortPieces: [fence(0, 0), fence(0, 1), fence(0, 2)] })).toBeNull();
    expect(
      validateFormation({ ...ok, fortPieces: [fence(0, 0), fence(0, 1), fence(0, 2), fence(0, 3)] }),
    ).toBe('formation_bad_piece');
    expect(validateFormation({ ...ok, fortPieces: [fence(1, 0)] })).toBe('formation_bad_piece');
    expect(validateFormation({ ...ok, fortLevel: 0, fortPieces: [fence(0, 0)] })).toBe('formation_bad_piece');
    expect(validateFormation({ ...ok, fortLevel: 2, fortPieces: [fence(0, 0)] })).toBe('formation_bad_piece');
    expect(
      validateFormation({
        ...ok,
        fortLevel: 2,
        fortPieces: [
          { piece: 'wall', col: 0, row: 0 },
          { piece: 'tower', col: 0, row: 0 },
        ],
      }),
    ).toBe('formation_bad_piece');
    expect(
      validateFormation({
        ...ok,
        fortLevel: 2,
        fortPieces: [
          { piece: 'wall', col: 0, row: 0 },
          { piece: 'tower', col: 2, row: 2 },
        ],
        cells: [],
      }),
    ).toBeNull();
    expect(
      validateFormation({ ...ok, kind: 'attack', cells: [sq('levy', 10, 0, 0)], fortPieces: [fence(0, 0)] }),
    ).toBe('formation_bad_piece');
  });
});

describe('validateFormation: fort placement', () => {
  const base = { kind: 'defence' as const, available: { levy: 60, archer: 40 }, fortLevel: 2 };
  it('refuses a squad on a wall and a non-archer on a tower, allows an archer on a tower', () => {
    const wall = [{ piece: 'wall' as const, col: 0, row: 1 }];
    const tower = [{ piece: 'tower' as const, col: 1, row: 1 }];
    expect(validateFormation({ ...base, cells: [sq('archer', 10, 0, 1)], fortPieces: wall })).toBe(
      'formation_bad_placement',
    );
    expect(validateFormation({ ...base, cells: [sq('levy', 10, 1, 1)], fortPieces: tower })).toBe(
      'formation_bad_placement',
    );
    expect(validateFormation({ ...base, cells: [sq('archer', 10, 1, 1)], fortPieces: tower })).toBeNull();
    expect(validateFormation({ ...base, cells: [sq('levy', 10, null, null)], fortPieces: wall })).toBeNull();
  });
  it('formationToSimSide moves legacy squads off walls with exact totals', () => {
    const side = formationToSimSide({
      cells: [sq('levy', 10, 0, 1), sq('archer', 10, 1, 1)],
      fortPieces: [
        { piece: 'wall', col: 0, row: 1 },
        { piece: 'tower', col: 1, row: 1 },
      ],
    });
    expect(side.squads.reduce((n, c) => n + c.size, 0)).toBe(20);
    expect(side.squads.find((c) => c.unit === 'levy')).not.toMatchObject({ col: 0, row: 1 });
    expect(side.squads.find((c) => c.unit === 'archer')).toMatchObject({ col: 1, row: 1 });
  });
});

describe('fairSplit', () => {
  it('sums exactly and gives the remainder to the largest fractions', () => {
    expect(fairSplit(10, [1 / 3, 1 / 3, 1 / 3])).toEqual([4, 3, 3]);
    expect(fairSplit(7, [0.5, 0.5])).toEqual([4, 3]);
    expect(fairSplit(100, [0.25, 0.25])).toEqual([25, 25]);
    expect(fairSplit(9, [0.6, 0.6])).toEqual([5, 4]);
    expect(fairSplit(0, [1])).toEqual([0]);
  });
});

describe('expandTemplate', () => {
  it('fills shares per unit and puts the rest on free board cells', () => {
    const t = [
      { unit: 'levy' as const, share: 0.5, col: 0, row: 0 },
      { unit: 'levy' as const, share: 0.25, col: 0, row: 1 },
      { unit: 'archer' as const, share: 1, col: 1, row: 2 },
    ];
    const out = expandTemplate(t, { levy: 41, archer: 12, swordsman: 3 }, { kind: 'defence' });
    expect(out).toEqual([
      sq('levy', 21, 0, 0),
      sq('levy', 10, 0, 1),
      sq('archer', 12, 1, 2),
      sq('levy', 10, 0, 2),
      sq('swordsman', 3, 0, 3),
    ]);
    expect(unassigned(out, { levy: 41, archer: 12, swordsman: 3 })).toEqual({});
  });
  it('keeps the last few of a unit as a small squad and splits big stacks across reserves', () => {
    const t = [
      { unit: 'archer' as const, share: 1, col: 1, row: 2 },
      { unit: 'healer' as const, share: 1, col: 1, row: 1 },
    ];
    const out = expandTemplate(t, { archer: 150, healer: 3 }, { kind: 'defence' });
    expect(out).toEqual([
      sq('archer', 60, 1, 2),
      sq('archer', 60, 0, 2),
      sq('archer', 30, 0, 1),
      sq('healer', 3, 0, 3),
    ]);
  });
  it('fields everyone in a garrison: small stacks fight, remainders join a squad with room', () => {
    for (const g of [
      { levy: 6, archer: 1, spearman: 4 },
      { levy: 23 },
      { levy: 300, archer: 7, healer: 2 },
    ]) {
      const cells = autoFormation(g, 0, 'attack');
      const want = Math.min(
        Object.values(g).reduce((n, x) => n + x, 0),
        FORMATION.maxSquads * FORMATION.squadMax,
      );
      expect(cells.reduce((n, c) => n + c.size, 0)).toBe(want);
    }
  });
  it('sends squads past the board cap to the reserve, never past 8 squads', () => {
    const t = [0, 1, 2, 3, 4].flatMap((row) => [
      { unit: 'levy' as const, share: 0.1, col: 0, row },
      { unit: 'levy' as const, share: 0.1, col: 1, row },
    ]);
    const out = expandTemplate(t, { levy: 200 }, { kind: 'defence', fortLevel: 1 });
    expect(out.filter((c) => c.col !== null)).toHaveLength(6);
    expect(out).toHaveLength(8);
    expect(
      validateFormation({ kind: 'defence', cells: out, available: { levy: 200 }, fortLevel: 1 }),
    ).toBeNull();
  });
  it('is valid for any garrison with the built-in template', () => {
    for (const g of [
      {},
      { levy: 4 },
      { levy: 300, archer: 7 },
      { levy: 20, swordsman: 33, spearman: 41, archer: 25, healer: 9 },
    ]) {
      const cells = autoFormation(g);
      expect(validateFormation({ kind: 'defence', cells, available: g })).toBeNull();
    }
    expect(AUTO_TEMPLATE.length).toBeLessThanOrEqual(FORMATION.maxSquads);
    expect(validateTemplate(AUTO_TEMPLATE)).toBeNull();
  });
});

describe('templateFromFormation', () => {
  it('round-trips a formation through the same garrison', () => {
    const g = { levy: 60, archer: 30 };
    const cells = [sq('levy', 40, 0, 0), sq('levy', 20, 0, 1), sq('archer', 30, 1, 1)];
    const t = templateFromFormation(cells, g);
    expect(validateTemplate(t)).toBeNull();
    expect(expandTemplate(t, g, { kind: 'defence' })).toEqual(cells);
  });
  it('drops reserves (they come back from leftovers)', () => {
    const t = templateFromFormation([sq('levy', 10, 0, 0), sq('levy', 10, null, null)], { levy: 20 });
    expect(t).toEqual([{ unit: 'levy', share: 0.5, col: 0, row: 0 }]);
  });
});

describe('validateTemplate', () => {
  it('refuses shares over 1 per unit and shared cells', () => {
    expect(
      validateTemplate([
        { unit: 'levy', share: 0.7, col: 0, row: 0 },
        { unit: 'levy', share: 0.7, col: 0, row: 1 },
      ]),
    ).toBe('formation_bad_cell');
    expect(
      validateTemplate([
        { unit: 'levy', share: 0.5, col: 0, row: 0 },
        { unit: 'archer', share: 0.5, col: 0, row: 0 },
      ]),
    ).toBe('formation_bad_cell');
  });
});

describe('fitToGarrison', () => {
  it('shrinks reserves first, then the last board squad', () => {
    const cells = [
      sq('levy', 20, 0, 0),
      sq('levy', 20, 0, 1),
      sq('levy', 10, null, null),
      sq('archer', 10, 1, 1),
    ];
    expect(fitToGarrison(cells, { levy: 35, archer: 10 })).toEqual([
      sq('levy', 20, 0, 0),
      sq('levy', 15, 0, 1),
      sq('archer', 10, 1, 1),
    ]);
    expect(formationCounts(fitToGarrison(cells, {}))).toEqual({});
  });
});

describe('fitFortPieces', () => {
  it('drops pieces a lower fort no longer gives', () => {
    const pieces = [
      { piece: 'wall' as const, col: 0, row: 1 },
      { piece: 'tower' as const, col: 1, row: 2 },
    ];
    expect(fitFortPieces(pieces, 2)).toEqual(pieces);
    expect(fitFortPieces(pieces, 1)).toEqual([]);
  });
});

describe('formationToSimSide', () => {
  it('feeds the sim', () => {
    const def = formationToSimSide({
      cells: autoFormation({ levy: 40, spearman: 30, archer: 20 }),
      fortPieces: [{ piece: 'fence', col: 0, row: 2 }],
    });
    const att = formationToSimSide({
      cells: [sq('swordsman', 30, 0, 2), sq('levy', 40, 0, 1)],
      fortPieces: [],
    });
    expect(att.fortPieces).toBeUndefined();
    const { log } = simulateBattle(att, def, { terrain: 'plain', fortLevel: 1 }, 'seed');
    expect(log.squads.length).toBe(att.squads.length + def.squads.length);
  });
});

describe('placeFortPieces', () => {
  it('places every piece the fort gives, keeping saved cells', () => {
    expect(placeFortPieces([], 0)).toEqual([]);
    expect(placeFortPieces([], 1)).toEqual([
      { piece: 'fence', col: 0, row: 1 },
      { piece: 'fence', col: 0, row: 2 },
      { piece: 'fence', col: 0, row: 3 },
    ]);
    const lvl2 = placeFortPieces(
      [
        { piece: 'fence', col: 0, row: 0 },
        { piece: 'tower', col: 2, row: 4 },
      ],
      2,
    );
    expect(lvl2).toHaveLength(4);
    expect(lvl2).toContainEqual({ piece: 'tower', col: 2, row: 4 });
    expect(lvl2.some((p) => p.piece === 'fence')).toBe(false);
    expect(
      validateFormation({ kind: 'defence', cells: [], available: {}, fortLevel: 2, fortPieces: lvl2 }),
    ).toBeNull();
    expect(placeFortPieces([], 3).filter((p) => p.piece === 'tower')).toHaveLength(2);
  });
});

describe('small garrisons fill the board first', () => {
  it('one squad of levy stands on the front middle, not in reserve', () => {
    expect(autoFormation({ levy: 5 })).toEqual([{ unit: 'levy', size: 5, col: 0, row: 2 }]);
    expect(autoFormation({ levy: 9 })).toEqual([{ unit: 'levy', size: 9, col: 0, row: 2 }]);
  });
  it('a template squad too small is merged, and leftovers take free board cells before the reserve', () => {
    const t = [
      { unit: 'levy' as const, share: 0.5, col: 0, row: 0 },
      { unit: 'levy' as const, share: 0.5, col: 0, row: 2 },
    ];
    expect(expandTemplate(t, { levy: 8 }, { kind: 'defence' })).toEqual([sq('levy', 8, 0, 2)]);
    const out = expandTemplate(t, { levy: 20, archer: 12 }, { kind: 'defence' });
    expect(out).toContainEqual(sq('archer', 12, 0, 1));
    expect(out.every((c) => c.col !== null)).toBe(true);
  });
  it('only squads past the board cap wait in reserve', () => {
    const out = autoFormation({ levy: 500 }, 1);
    expect(out.filter((c) => c.col !== null)).toHaveLength(6);
    expect(out).toHaveLength(8);
  });
});

describe('Combat V4 open reserves', () => {
  const MIX = {
    levy: 120,
    spearman: 140,
    swordsman: 120,
    archer: 140,
    healer: 40,
    cavalry: 30,
    catapult: 10,
  };
  const total = (cells: readonly FormationCell[]) => cells.reduce((n, c) => n + c.size, 0);

  it('legacy rules still leave troops out: 375 of 600 fight in 8 squads', () => {
    const out = autoFormation(MIX, 0, 'attack');
    expect(out).toHaveLength(FORMATION.maxSquads);
    expect(total(out)).toBe(375);
  });

  it('V4 places all 600: the board stays at 8 squads, the rest are reserve squads within each unit cap', () => {
    const out = autoFormation(MIX, 0, 'attack', true);
    expect(total(out)).toBe(600);
    expect(formationCounts(out)).toEqual(MIX);
    expect(out.filter((c) => c.col !== null)).toHaveLength(8);
    expect(out.length).toBeGreaterThan(8);
    expect(out.length).toBeLessThanOrEqual(FORMATION.maxSquadsOpen);
    for (const c of out) expect(c.size).toBeLessThanOrEqual(squadMaxFor(c.unit));
    expect(validateFormation({ kind: 'attack', cells: out, available: MIX, combatV4: true })).toBeNull();
    expect(validateFormation({ kind: 'attack', cells: out, available: MIX, combatV4: false })).toBe(
      'formation_too_many_squads',
    );
  });

  it('a defender keeps its fort-level board cap; the rest wait in reserve', () => {
    const out = autoFormation({ levy: 500, spearman: 200 }, 0, 'defence', true);
    expect(total(out)).toBe(700);
    expect(out.filter((c) => c.col !== null)).toHaveLength(6);
  });

  it('board cells stay capped even with open reserves', () => {
    const cells = [
      ...[0, 1, 2, 3, 4].map((row) => sq('levy', 10, 0, row)),
      sq('levy', 10, 1, 0),
      sq('levy', 10, 1, 1),
      sq('levy', 10, 1, 2),
      sq('levy', 10, 1, 3),
    ];
    expect(validateFormation({ kind: 'attack', cells, available: { levy: 90 }, combatV4: true })).toBe(
      'formation_board_full',
    );
  });

  it('a saved formation gets troops added since saving as reserve squads (V4 only)', () => {
    const saved = [sq('levy', 20, 0, 2)];
    const garrison = { levy: 150, archer: 3 };
    expect(fitToGarrison(saved, garrison)).toEqual(saved);
    const out = fitToGarrison(saved, garrison, { openReserves: true });
    expect(total(out)).toBe(153);
    expect(out[0]).toEqual(saved[0]);
    expect(out.slice(1).every((c) => c.col === null)).toBe(true);
  });

  it('leftover reserves fold a last few under the squad minimum into a squad with room', () => {
    const out = withLeftoverReserves([sq('levy', 30, 0, 2)], { levy: 33 });
    expect(out).toEqual([sq('levy', 33, 0, 2)]);
  });

  it('never exceeds the ceiling', () => {
    const out = withLeftoverReserves([], { levy: 60 * (FORMATION.maxSquadsOpen + 10) });
    expect(out).toHaveLength(FORMATION.maxSquadsOpen);
  });
});
