import { describe, expect, it } from 'vitest';
import { validateFormation } from '@mamalik/shared';
import {
  addSquad,
  boardCount,
  movePiece,
  moveSquad,
  remaining,
  reserveCount,
  resizeSquad,
  sizeRange,
  trayBlocked,
  type Draft,
} from './draft.ts';

const ctx = { garrison: { levy: 45, archer: 12, healer: 3 }, fortLevel: 1 };
const empty: Draft = { cells: [], fortPieces: [] };
const must = (r: ReturnType<typeof addSquad>): Draft => {
  if (!r.ok) throw new Error(r.why);
  return r.draft;
};

describe('formation draft', () => {
  it('drops a default-size squad and tracks what is left', () => {
    let d = must(addSquad(empty, ctx, 'levy', { col: 0, row: 2 }));
    expect(d.cells[0]).toEqual({ unit: 'levy', size: 20, col: 0, row: 2 });
    d = must(addSquad(d, ctx, 'levy', { col: 0, row: 1 }));
    d = must(addSquad(d, ctx, 'archer', null));
    expect(d.cells.map((c) => c.size)).toEqual([20, 20, 12]);
    expect(remaining(d, ctx)).toEqual({ levy: 5, healer: 3 });
    // The last 3 healers may stand as a small squad; nothing left of a unit can't.
    expect(trayBlocked(d, ctx, 'healer')).toBeNull();
    expect(trayBlocked(d, ctx, 'archer')).not.toBeNull();
    expect(addSquad(d, ctx, 'levy', { col: 0, row: 2 }).ok).toBe(false);
    expect(boardCount(d)).toBe(2);
    expect(reserveCount(d)).toBe(1);
    expect(validateFormation({ kind: 'defence', cells: d.cells, available: ctx.garrison })).toBeNull();
  });

  it('swaps squads, sends to reserve and respects the board cap', () => {
    let d: Draft = {
      cells: [0, 1, 2, 3, 4, 5].map((row) => ({
        unit: 'levy' as const,
        size: 5,
        col: row < 5 ? 0 : 1,
        row: row % 5,
      })),
      fortPieces: [],
    };
    d = must(addSquad(d, ctx, 'levy', null));
    expect(addSquad(d, ctx, 'levy', { col: 2, row: 0 }).ok).toBe(false);
    expect(moveSquad(d, ctx, 6, { col: 2, row: 2 }).ok).toBe(false);
    const swapped = must(moveSquad(d, ctx, 6, { col: 0, row: 0 }));
    expect(swapped.cells[6]).toMatchObject({ col: 0, row: 0 });
    expect(swapped.cells[0]).toMatchObject({ col: null, row: null });
    const moved = must(moveSquad(d, ctx, 0, { col: 0, row: 1 }));
    expect(moved.cells[1]).toMatchObject({ col: 0, row: 0 });
  });

  it('keeps sizes within min, max and the garrison', () => {
    const d = must(addSquad(empty, ctx, 'archer', { col: 1, row: 1 }));
    expect(sizeRange(d, ctx, 0)).toEqual({ min: 5, max: 12 });
    expect(must(resizeSquad(d, ctx, 0, 99)).cells[0]?.size).toBe(12);
    expect(must(resizeSquad(d, ctx, 0, 1)).cells[0]?.size).toBe(5);
  });

  it('moves fort pieces only to allowed cells', () => {
    const d: Draft = {
      cells: [],
      fortPieces: [
        { piece: 'fence', col: 0, row: 1 },
        { piece: 'fence', col: 0, row: 2 },
      ],
    };
    expect(movePiece(d, 0, { col: 1, row: 1 }).ok).toBe(false);
    expect(must(movePiece(d, 0, { col: 0, row: 4 })).fortPieces[0]).toEqual({
      piece: 'fence',
      col: 0,
      row: 4,
    });
    const swapped = must(movePiece(d, 0, { col: 0, row: 2 }));
    expect(swapped.fortPieces).toEqual([
      { piece: 'fence', col: 0, row: 2 },
      { piece: 'fence', col: 0, row: 1 },
    ]);
  });
});
