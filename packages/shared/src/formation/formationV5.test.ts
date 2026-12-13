import { describe, expect, it } from 'vitest';
import { ALL_SIM_UNITS, type SimTerrain } from '../config/battleSim.ts';
import { FORMATION_V5 } from '../config/formation.ts';
import { placementProblemV5, simulateBattleV5 } from '../battle/v5/index.ts';
import type { SimCounts } from '../training/training.ts';
import {
  arenaForRegion,
  arenaV5For,
  autoFormationV5,
  deployFormationV5,
  expandTemplateV5,
  formationCountsV5,
  formationToSimSideV5,
  placeFortPiecesV5,
  templateFromFormationV5,
  validateFormationV5,
  validateTemplateV5,
  SetFormationCommandV5,
  type FormationCellV5,
  type FortPieceCellV5,
} from './formationV5.ts';

const TERRAINS: SimTerrain[] = ['plain', 'forest', 'river', 'mountain'];
const total = (c: readonly { size: number }[]) => c.reduce((s, q) => s + q.size, 0);
const rosterTotal = (r: SimCounts) => ALL_SIM_UNITS.reduce((s, u) => s + (r[u] ?? 0), 0);

const ROSTERS: SimCounts[] = [
  { levy: 12 },
  { spearman: 30, archer: 14 },
  { levy: 80, swordsman: 70, spearman: 66, archer: 90, healer: 12, cavalry: 25, catapult: 9 },
  { levy: 900, swordsman: 700, spearman: 400, archer: 800, healer: 90, cavalry: 120, catapult: 40 },
  { catapult: 3, healer: 2 },
];

describe('arena for a region', () => {
  it('is stable per season and region and differs between regions', () => {
    const a = arenaForRegion('s1', { id: 'r1', terrain: 'forest' }, 2);
    expect(arenaForRegion('s1', { id: 'r1', terrain: 'forest' }, 2)).toBe(a);
    expect(a.terrain).toBe('forest');
    expect(a.fortLevel).toBe(2);
    expect(a.squadCap).toBeLessThanOrEqual(FORMATION_V5.maxSquads);
    const other = arenaForRegion('s1', { id: 'r2', terrain: 'forest' }, 2);
    expect(other.rows).not.toEqual(a.rows);
  });
});

describe('autoFormationV5', () => {
  it('is legal and deploys every soldier, on every terrain, side and roster', () => {
    for (const terrain of TERRAINS)
      for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']) {
        const arena = arenaV5For({ terrain, key, fortLevel: 3 });
        const pieces = placeFortPiecesV5(arena, [], 3);
        for (const roster of ROSTERS)
          for (const side of ['attacker', 'defender'] as const) {
            const cells = autoFormationV5(arena, side, roster, undefined, { fortPieces: pieces });
            expect(total(cells)).toBe(rosterTotal(roster));
            expect(formationCountsV5(cells)).toEqual(roster);
            const p = side === 'defender' ? pieces : [];
            expect(placementProblemV5(arena, side, cells, p)).toBeNull();
          }
      }
  });

  it('puts melee in front, ranged behind, catapults at the rear', () => {
    const arena = arenaV5For({ terrain: 'plain', key: 'order' });
    const cells = autoFormationV5(arena, 'attacker', ROSTERS[2] as SimCounts);
    const mean = (u: string) => {
      const xs = cells.filter((c) => c.unit === u);
      return xs.reduce((s, c) => s + c.y, 0) / xs.length;
    };
    // The attacker advances towards y = 0, so "front" is the smaller y.
    expect(mean('swordsman')).toBeLessThan(mean('archer'));
    expect(mean('archer')).toBeLessThan(mean('catapult'));
  });

  it('returns nothing for an empty roster and the home guard last otherwise', () => {
    const arena = arenaV5For({ terrain: 'plain', key: 'guard' });
    expect(autoFormationV5(arena, 'defender', {})).toEqual([]);
    const only = autoFormationV5(arena, 'defender', {}, 'defence', { homeGuard: 40 });
    expect(only).toHaveLength(1);
    const cells = autoFormationV5(arena, 'defender', ROSTERS[2] as SimCounts, 'defence', { homeGuard: 52 });
    expect(cells[cells.length - 1]).toMatchObject({ unit: 'levy', size: 52 });
    expect(total(cells)).toBe(rosterTotal(ROSTERS[2] as SimCounts) + 52);
    expect(placementProblemV5(arena, 'defender', cells)).toBeNull();
  });

  it('feeds the V5 simulator', () => {
    const arena = arenaV5For({ terrain: 'river', key: 'sim', fortLevel: 2 });
    const pieces = placeFortPiecesV5(arena, [], 2);
    const a = formationToSimSideV5(autoFormationV5(arena, 'attacker', ROSTERS[2] as SimCounts));
    const d = formationToSimSideV5(
      autoFormationV5(arena, 'defender', ROSTERS[1] as SimCounts, 'defence', { fortPieces: pieces }),
      pieces,
    );
    const { result, log } = simulateBattleV5(a, d, arena, 'seed');
    expect(log.sim_version).toBe(8);
    expect(['attacker', 'defender']).toContain(result.winner);
  });
});

describe('placeFortPiecesV5', () => {
  it('places exactly what the fort level allows, legally, and keeps valid saved pieces', () => {
    for (const level of [0, 1, 2, 3]) {
      const arena = arenaV5For({ terrain: 'mountain', key: 'fort', fortLevel: level });
      const pieces = placeFortPiecesV5(arena, [], level);
      expect(placementProblemV5(arena, 'defender', [], pieces)).toBeNull();
      expect(pieces.length).toBe([0, 3, 4, 5][level]);
    }
    const arena = arenaV5For({ terrain: 'plain', key: 'fort2', fortLevel: 1 });
    const first = placeFortPiecesV5(arena, [], 1);
    expect(placeFortPiecesV5(arena, first, 1)).toEqual(first);
    // A wall is not allowed at fort level 1.
    const none = placeFortPiecesV5(arena, [{ piece: 'wall', x: 18, y: 12 }], 1);
    expect(none.every((p) => p.piece === 'fence')).toBe(true);
  });
});

describe('deployFormationV5', () => {
  const arena = arenaV5For({ terrain: 'forest', key: 'deploy' });

  it('keeps a legal saved formation and tops it up with the leftovers', () => {
    const roster = { swordsman: 40, archer: 30 };
    const saved: FormationCellV5[] = [{ unit: 'swordsman', size: 20, x: 18, y: 36 }];
    const cells = deployFormationV5(arena, 'attacker', saved, roster);
    expect(cells[0]).toEqual({ unit: 'swordsman', size: 40, x: 18, y: 36 });
    expect(formationCountsV5(cells)).toEqual(roster);
    expect(placementProblemV5(arena, 'attacker', cells)).toBeNull();
  });

  it('re-places squads that are illegal here and shrinks to what is left', () => {
    const roster = { swordsman: 10, archer: 5 };
    const saved: FormationCellV5[] = [
      { unit: 'swordsman', size: 30, x: 2, y: 0 }, // wrong band
      { unit: 'archer', size: 20, x: 30, y: 40 },
    ];
    const cells = deployFormationV5(arena, 'attacker', saved, roster);
    expect(formationCountsV5(cells)).toEqual(roster);
    expect(placementProblemV5(arena, 'attacker', cells)).toBeNull();
  });

  it('never fails: nonsense input yields the built-in deployment', () => {
    const roster = ROSTERS[2] as SimCounts;
    const saved: FormationCellV5[] = Array.from({ length: 10 }, () => ({
      unit: 'levy' as const,
      size: 5,
      x: 0,
      y: 0,
    }));
    const cells = deployFormationV5(arena, 'defender', saved, roster, { homeGuard: 20 });
    expect(total(cells)).toBe(rosterTotal(roster) + 20);
    expect(cells[cells.length - 1]).toMatchObject({ unit: 'levy', size: 20 });
    expect(placementProblemV5(arena, 'defender', cells)).toBeNull();
  });
});

describe('templates', () => {
  it('expands by share on any roster and round-trips from a formation', () => {
    const arena = arenaV5For({ terrain: 'plain', key: 'tpl' });
    const roster = ROSTERS[2] as SimCounts;
    const base = autoFormationV5(arena, 'attacker', roster);
    const tpl = templateFromFormationV5(base, roster);
    expect(validateTemplateV5(tpl, 'attack')).toBeNull();
    const bigger = { ...roster, archer: 300 };
    const cells = expandTemplateV5(arena, 'attacker', tpl, bigger);
    expect(formationCountsV5(cells)).toEqual(bigger);
    expect(placementProblemV5(arena, 'attacker', cells)).toBeNull();
    const same = expandTemplateV5(arena, 'attacker', tpl, roster);
    expect(same).toEqual(base);
  });

  it('rejects bad templates', () => {
    expect(validateTemplateV5([{ unit: 'levy', share: 1, x: 5, y: 2 }], 'attack')).toBe('formation_bad_cell');
    expect(
      validateTemplateV5(
        [
          { unit: 'levy', share: 0.7, x: 5, y: 40 },
          { unit: 'levy', share: 0.7, x: 20, y: 40 },
        ],
        'attack',
      ),
    ).toBe('formation_bad_cell');
    expect(
      validateTemplateV5(
        [
          { unit: 'levy', share: 0.5, x: 5, y: 40 },
          { unit: 'archer', share: 0.5, x: 6, y: 41 },
        ],
        'attack',
      ),
    ).toBe('formation_bad_cell');
  });
});

describe('validateFormationV5', () => {
  const arena = arenaV5For({ terrain: 'plain', key: 'val', fortLevel: 2 });
  const available = { spearman: 30, archer: 20 };
  const ok: FormationCellV5[] = [
    { unit: 'spearman', size: 30, x: 17, y: 36 },
    { unit: 'archer', size: 20, x: 17, y: 42 },
  ];
  const base = { arena, kind: 'attack' as const, available };

  it('accepts a legal formation and gives the right error for each fault', () => {
    expect(validateFormationV5({ ...base, cells: ok })).toBeNull();
    expect(validateFormationV5({ ...base, cells: [] })).toBe('formation_empty');
    expect(validateFormationV5({ ...base, cells: [{ ...(ok[0] as FormationCellV5), size: 31 }] })).toBe(
      'formation_not_enough_troops',
    );
    expect(validateFormationV5({ ...base, cells: [{ ...(ok[0] as FormationCellV5), size: 0 }] })).toBe(
      'formation_bad_size',
    );
    expect(validateFormationV5({ ...base, cells: [{ ...(ok[0] as FormationCellV5), y: 5 }] })).toBe(
      'formation_bad_cell',
    );
    expect(
      validateFormationV5({
        ...base,
        cells: [ok[0] as FormationCellV5, { ...(ok[1] as FormationCellV5), y: 37 }],
      }),
    ).toBe('formation_bad_cell');
    const many = Array.from({ length: arena.squadCap + 1 }, (_, i) => ({
      unit: 'levy' as const,
      size: 1,
      x: i,
      y: 40,
    }));
    expect(validateFormationV5({ ...base, available: { levy: 99 }, cells: many })).toBe(
      'formation_too_many_squads',
    );
    expect(validateFormationV5({ ...base, cells: ok, fortPieces: [{ piece: 'fence', x: 17, y: 10 }] })).toBe(
      'formation_bad_piece',
    );
  });

  it('checks fort pieces and walls for a defence', () => {
    const d = { arena, kind: 'defence' as const, available };
    const pieces = placeFortPiecesV5(arena, [], 2);
    const wall = pieces.find((p) => p.piece === 'wall') as FortPieceCellV5;
    expect(validateFormationV5({ ...d, cells: [], fortPieces: pieces })).toBeNull();
    expect(
      validateFormationV5({
        ...d,
        cells: [{ unit: 'spearman', size: 5, x: wall.x, y: wall.y }],
        fortPieces: pieces,
      }),
    ).toBe('formation_bad_placement');
    const extra = [...pieces, { piece: 'wall' as const, x: 1, y: 2 }];
    expect(validateFormationV5({ ...d, cells: [], fortPieces: extra })).toBe('formation_bad_piece');
  });
});

describe('commands', () => {
  it('parse V5 cells and reject V4 ones', () => {
    expect(
      SetFormationCommandV5.parse({ cells: [{ unit: 'levy', size: 4, x: 3, y: 4 }] }).fortPieces,
    ).toEqual([]);
    expect(
      SetFormationCommandV5.safeParse({ cells: [{ unit: 'levy', size: 4, col: 0, row: 1 }] }).success,
    ).toBe(false);
    expect(SetFormationCommandV5.safeParse({ cells: [{ unit: 'levy', size: 4, x: 99, y: 4 }] }).success).toBe(
      false,
    );
  });
});
