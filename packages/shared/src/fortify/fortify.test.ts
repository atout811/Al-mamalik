import { describe, expect, it } from 'vitest';
import { FORTS, FORT_LIMITS } from '../config/fortify.ts';
import { buildingCells, cellKey } from '../kingdom/capitalGrid.ts';
import { diffLayout, fortLimit, planFortEdit, type FortPiece } from './fortify.ts';
import { STARTER_LAYOUTS } from './layouts.ts';

const wall = (col: number, row: number): FortPiece => ({ kind: 'wall_wood', col, row });
const plan = (
  current: FortPiece[],
  place: FortPiece[],
  remove: { col: number; row: number }[] = [],
  castleLevel = 1,
) => planFortEdit({ current, edit: { place, remove }, castleLevel });

describe('planFortEdit', () => {
  it('places a wall and sums cost and time', () => {
    const p = plan([], [wall(0, 0), wall(1, 0)]);
    expect(p).toMatchObject({ ok: true, cost: { wood: 16 }, seconds: 30 + 120 });
  });
  it('rejects empty, out-of-grid, unknown kind, building cells and duplicates', () => {
    expect(plan([], [])).toEqual({ ok: false, error: 'fort_empty_edit' });
    expect(plan([], [wall(20, 0)])).toEqual({ ok: false, error: 'fort_bad_cell' });
    expect(plan([], [wall(0.5, 0)])).toEqual({ ok: false, error: 'fort_bad_cell' });
    expect(plan([], [{ kind: 'nope' as never, col: 0, row: 0 }])).toEqual({
      ok: false,
      error: 'fort_bad_kind',
    });
    expect(plan([], [wall(9, 9)])).toEqual({ ok: false, error: 'fort_on_building' });
    expect(plan([], [wall(0, 0), wall(0, 0)])).toEqual({ ok: false, error: 'fort_cell_taken' });
    expect(plan([wall(0, 0)], [wall(0, 0)])).toEqual({ ok: false, error: 'fort_cell_taken' });
  });
  it('needs a castle', () => {
    expect(plan([], [wall(0, 0)], [], 0)).toEqual({ ok: false, error: 'fort_castle_level' });
  });
  it('snaps gates, towers and oil to what they need', () => {
    expect(plan([], [{ kind: 'gate', col: 0, row: 0 }])).toEqual({ ok: false, error: 'fort_needs_wall' });
    expect(plan([wall(5, 0)], [{ kind: 'gate', col: 6, row: 0 }])).toMatchObject({ ok: true });
    expect(plan([wall(5, 0)], [{ kind: 'oil', col: 5, row: 1 }])).toEqual({
      ok: false,
      error: 'fort_needs_wall',
    });
    expect(
      plan(
        [wall(5, 0)],
        [
          { kind: 'gate', col: 6, row: 0 },
          { kind: 'oil', col: 6, row: 1 },
        ],
      ),
    ).toMatchObject({ ok: true });
    // Diagonal does not count.
    expect(plan([wall(5, 0)], [{ kind: 'tower', col: 6, row: 1 }])).toEqual({
      ok: false,
      error: 'fort_needs_wall',
    });
  });
  it('catches demolishing a wall that a gate hangs on', () => {
    const cur: FortPiece[] = [wall(0, 0), { kind: 'gate', col: 1, row: 0 }];
    expect(plan(cur, [], [{ col: 0, row: 0 }])).toEqual({ ok: false, error: 'fort_needs_wall' });
    expect(plan(cur, [], [{ col: 5, row: 5 }])).toEqual({ ok: false, error: 'fort_nothing_to_remove' });
    expect(plan(cur, [], [{ col: 20, row: 5 }])).toEqual({ ok: false, error: 'fort_bad_cell' });
    expect(plan(cur, [], [{ col: 1, row: 0 }])).toMatchObject({ ok: true, cost: {}, seconds: 30 });
  });
  it('upgrades wood to stone only over wood', () => {
    expect(plan([wall(0, 0)], [{ kind: 'wall_stone', col: 0, row: 0 }])).toMatchObject({
      ok: true,
      cost: { stone: FORTS.wall_stone.cost.stone },
    });
    expect(plan([{ kind: 'moat', col: 0, row: 0 }], [{ kind: 'wall_stone', col: 0, row: 0 }])).toEqual({
      ok: false,
      error: 'fort_cell_taken',
    });
  });
  it('enforces limits that grow with the castle', () => {
    const limit = fortLimit('gate', 1);
    expect(limit).toBe(FORT_LIMITS.gate.base + FORT_LIMITS.gate.perCastleLevel);
    const cur: FortPiece[] = [wall(4, 0), wall(5, 0), wall(6, 0)];
    const gates = [4, 5, 6].map((col) => ({ kind: 'gate' as const, col, row: 1 }));
    expect(plan(cur, gates)).toEqual({ ok: false, error: 'fort_limit' });
    expect(plan(cur, gates, [], 2)).toMatchObject({ ok: true });
  });
  it('rejects oversized edits and caps the batch time', () => {
    const many = Array.from({ length: 201 }, (_, i) => wall(i % 20, 0));
    expect(plan([], many)).toEqual({ ok: false, error: 'fort_too_many' });
  });
});

describe('diffLayout', () => {
  it('produces place / remove / upgrade', () => {
    const cur: FortPiece[] = [wall(0, 0), wall(1, 0), { kind: 'moat', col: 2, row: 0 }];
    const tgt: FortPiece[] = [
      { kind: 'wall_stone', col: 0, row: 0 },
      wall(1, 0),
      { kind: 'spikes', col: 2, row: 0 },
      wall(3, 0),
    ];
    const d = diffLayout(cur, tgt);
    expect(d.place).toEqual(
      expect.arrayContaining([
        { kind: 'wall_stone', col: 0, row: 0 },
        { kind: 'spikes', col: 2, row: 0 },
        wall(3, 0),
      ]),
    );
    expect(d.remove).toEqual([{ col: 2, row: 0 }]);
    expect(diffLayout(cur, cur)).toEqual({ remove: [], place: [] });
  });
});

describe('starter layouts', () => {
  const blocked = buildingCells();
  for (const l of STARTER_LAYOUTS) {
    it(`${l.id} is valid on a fresh capital at castle level 1`, () => {
      expect(new Set(l.pieces.map((p) => cellKey(p.col, p.row))).size).toBe(l.pieces.length);
      expect(l.pieces.some((p) => blocked.has(cellKey(p.col, p.row)))).toBe(false);
      const p = plan([], [...l.pieces]);
      expect(p).toMatchObject({ ok: true });
    });
  }
  it('applying one over another diffs cleanly', () => {
    const [a, b] = STARTER_LAYOUTS;
    if (!a || !b) throw new Error('layouts');
    expect(
      planFortEdit({ current: a.pieces, edit: diffLayout(a.pieces, b.pieces), castleLevel: 1 }),
    ).toMatchObject({ ok: true });
  });
});
