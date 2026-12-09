import { describe, expect, it } from 'vitest';
import { validateFormation } from '@mamalik/shared';
import {
  addSquad,
  boardCount,
  movePiece,
  moveSquad,
  remaining,
  reserveCount,
  reserveTiles,
  resizeSquad,
  sizeRange,
  squadLimit,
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

  it('piece swaps obey the wall and tower placement rule on both cells', () => {
    const wallOver = must(addSquad({ cells: [], fortPieces: [] }, ctx, 'levy', { col: 0, row: 2 }));
    const withPiece: Draft = { ...wallOver, fortPieces: [{ piece: 'wall', col: 1, row: 1 }] };
    // A wall can't land on a squad.
    expect(movePiece(withPiece, 0, { col: 0, row: 2 }).ok).toBe(false);
    // A tower can't land on a non-archer.
    const tower: Draft = { ...wallOver, fortPieces: [{ piece: 'tower', col: 1, row: 1 }] };
    expect(movePiece(tower, 0, { col: 0, row: 2 }).ok).toBe(false);
    // Swapping a wall onto a tower: the tower would land on the wall's old cell, where a levy squad stands.
    const both: Draft = {
      cells: [{ unit: 'levy', size: 20, col: 1, row: 1 }],
      fortPieces: [
        { piece: 'wall', col: 0, row: 3 },
        { piece: 'tower', col: 1, row: 4 },
      ],
    };
    expect(movePiece(both, 1, { col: 0, row: 3 }).ok).toBe(true);
    const stuck: Draft = {
      cells: [{ unit: 'levy', size: 20, col: 0, row: 3 }],
      fortPieces: [
        { piece: 'tower', col: 1, row: 4 },
        { piece: 'wall', col: 2, row: 2 },
      ],
    };
    // Tower moves onto the wall's cell: the wall lands on (1,4) (free), fine; but onto a levy cell is refused.
    expect(movePiece(stuck, 0, { col: 2, row: 2 }).ok).toBe(true);
    const swapOnSquad: Draft = {
      cells: [{ unit: 'levy', size: 20, col: 1, row: 4 }],
      fortPieces: [
        { piece: 'tower', col: 1, row: 4 },
        { piece: 'wall', col: 2, row: 2 },
      ],
    };
    expect(movePiece(swapOnSquad, 1, { col: 1, row: 4 }).ok).toBe(false);
  });
});

describe('formation draft with catapults (Combat V2)', () => {
  const v2 = { garrison: { levy: 20, catapult: 12 }, fortLevel: 1 };

  it('a catapult squad is five men at most, and the rest make another squad', () => {
    let d = must(addSquad(empty, v2, 'catapult', { col: 2, row: 2 }));
    expect(d.cells[0]).toEqual({ unit: 'catapult', size: 5, col: 2, row: 2 });
    expect(sizeRange(d, v2, 0)).toEqual({ min: 5, max: 5 });
    d = must(addSquad(d, v2, 'catapult', { col: 2, row: 1 }));
    expect(remaining(d, v2).catapult).toBe(2);
    // The last two (under a squad's minimum) join only when the others are already full.
    expect(trayBlocked(d, v2, 'catapult')).toBeNull();
    expect(validateFormation({ kind: 'defence', cells: d.cells, available: v2.garrison })).toBeNull();
  });
});

describe('formation draft with heavy cavalry (Combat V3)', () => {
  const v3 = { garrison: { levy: 20, cavalry: 23 }, fortLevel: 1 };

  it('a cavalry squad caps at ten riders and allows leftovers once full', () => {
    let d = must(addSquad(empty, v3, 'cavalry', { col: 1, row: 0 }));
    expect(d.cells[0]).toEqual({ unit: 'cavalry', size: 10, col: 1, row: 0 });
    expect(sizeRange(d, v3, 0)).toEqual({ min: 5, max: 10 });
    d = must(addSquad(d, v3, 'cavalry', { col: 1, row: 4 }));
    expect(remaining(d, v3).cavalry).toBe(3);
    expect(trayBlocked(d, v3, 'cavalry')).toBeNull();
    expect(
      validateFormation({ kind: 'defence', cells: d.cells, available: v3.garrison, combatV3: true }),
    ).toBeNull();
    expect(
      validateFormation({ kind: 'defence', cells: d.cells, available: v3.garrison, combatV3: false }),
    ).not.toBeNull();
  });
});

describe('open reserves (Combat V4)', () => {
  const big = { garrison: { levy: 900, archer: 300 }, fortLevel: 0, kind: 'attack' as const };
  const reserve = (unit: 'levy' | 'archer', size = 20) => ({ unit, size, col: null, row: null });

  it('older rules stop at 8 squads, V4 at the open ceiling', () => {
    const eight: Draft = { cells: Array.from({ length: 8 }, () => reserve('levy', 5)), fortPieces: [] };
    expect(trayBlocked(eight, big, 'levy')).not.toBeNull();
    const open = { ...big, openReserves: true };
    expect(trayBlocked(eight, open, 'levy')).toBeNull();
    const full: Draft = {
      cells: Array.from({ length: squadLimit(open) }, () => reserve('levy', 5)),
      fortPieces: [],
    };
    expect(trayBlocked(full, open, 'levy')).not.toBeNull();
  });

  it('the board stays capped even when reserves are open', () => {
    const open = { ...big, openReserves: true };
    let d: Draft = { cells: [], fortPieces: [] };
    for (let i = 0; i < 8; i++) d = must(addSquad(d, open, 'levy', { col: i % 3, row: Math.floor(i / 3) }));
    expect(addSquad(d, open, 'levy', { col: 2, row: 4 }).ok).toBe(false);
    d = must(addSquad(d, open, 'levy', null));
    expect(d.cells).toHaveLength(9);
    expect(boardCount(d)).toBe(8);
  });

  it('reserveTiles stacks reserve squads by unit in open mode and lists each squad otherwise', () => {
    const d: Draft = {
      cells: [
        reserve('levy'),
        { unit: 'levy', size: 20, col: 0, row: 0 },
        reserve('archer'),
        reserve('levy', 10),
      ],
      fortPieces: [],
    };
    expect(reserveTiles(d)).toHaveLength(3);
    const tiles = reserveTiles(d, true);
    expect(tiles).toEqual([
      { unit: 'levy', indexes: [0, 3], men: 30 },
      { unit: 'archer', indexes: [2], men: 20 },
    ]);
  });
});
