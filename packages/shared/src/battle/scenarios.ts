/**
 * Reference armies for the battle-sim tests, the seed sweep and the future training arena.
 * Not used by the rules themselves.
 */
import type { SimUnit } from '../config/battleSim.ts';
import type { SimSide, SimSquadInput } from './types.ts';

const sq = (unit: SimUnit, size: number, col: number | null, row: number | null): SimSquadInput => ({
  unit,
  size,
  col,
  row,
});

/** A sensible mixed army of 8 squads (~120 soldiers): melee in front, archers behind, a healer in the middle. */
export function standardArmy(scale = 1): SimSide {
  const n = (base: number): number => Math.max(1, Math.round(base * scale));
  return {
    squads: [
      sq('levy', n(20), 0, 0),
      sq('swordsman', n(15), 0, 1),
      sq('spearman', n(15), 0, 2),
      sq('swordsman', n(15), 0, 3),
      sq('levy', n(20), 0, 4),
      sq('archer', n(15), 1, 1),
      sq('archer', n(15), 1, 3),
      sq('healer', n(8), 1, 2),
    ],
  };
}

/** The same troops as `standardArmy`, badly placed: archers and the healer up front, melee at the back. */
export function careless(scale = 1): SimSide {
  const n = (base: number): number => Math.max(1, Math.round(base * scale));
  return {
    squads: [
      sq('archer', n(15), 0, 1),
      sq('archer', n(15), 0, 3),
      sq('healer', n(8), 0, 2),
      sq('levy', n(20), 2, 0),
      sq('swordsman', n(15), 2, 1),
      sq('spearman', n(15), 2, 2),
      sq('swordsman', n(15), 2, 3),
      sq('levy', n(20), 2, 4),
    ],
  };
}

/** Four squads of one unit across the front, `size` each. */
export function block(unit: SimUnit, size: number, col = 0): SimSide {
  return { squads: [0, 1, 2, 3].map((row) => sq(unit, size, col, row)) };
}
