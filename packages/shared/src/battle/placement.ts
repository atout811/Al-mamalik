import { BATTLE_SIM, type BattleSimConfig, type SimAnyUnit, type SimPieceKind } from '../config/battleSim.ts';

/**
 * Where a squad may stand relative to a fort piece (GDD §8, owner decision 2026-12-05): only archers stand on
 * a tower and no squad stands on a wall. A fence cell stays open to any squad (it is the front line behind
 * which nothing hides; the sim already lets its squad take the hits for the fence). One rule for the sim, the
 * server's save check and the client editor.
 */
export function squadMayStandOn(unit: SimAnyUnit, piece: SimPieceKind | undefined): boolean {
  if (piece === 'wall') return false;
  if (piece === 'tower') return unit === 'archer';
  return true;
}

interface PlacedLike {
  readonly unit: SimAnyUnit;
  readonly col: number | null;
  readonly row: number | null;
}
interface PieceLike {
  readonly piece: SimPieceKind;
  readonly col: number;
  readonly row: number;
}

/** First placement problem of squads against pieces, or null. */
export function placementProblem(
  squads: readonly PlacedLike[],
  pieces: readonly PieceLike[],
): 'wall' | 'tower' | null {
  for (const sq of squads) {
    if (sq.col === null || sq.row === null) continue;
    const p = pieces.find((q) => q.col === sq.col && q.row === sq.row);
    if (p && !squadMayStandOn(sq.unit, p.piece)) return p.piece === 'wall' ? 'wall' : 'tower';
  }
  return null;
}

/**
 * Legacy repair, used only when a battle is built from data saved before this rule (or when fort pieces were
 * later placed under a squad). Every illegal squad moves to the nearest free legal board cell (Chebyshev
 * distance, ties by lower col then lower row; squads are handled in list order), or into reserve when the board
 * has no such cell. Sizes never change, so troop totals stay exact. Deterministic; legal input is returned as is.
 */
export function relocateIllegalSquads<T extends PlacedLike>(
  squads: readonly T[],
  pieces: readonly PieceLike[],
  cfg: BattleSimConfig = BATTLE_SIM,
): T[] {
  if (!pieces.length || !placementProblem(squads, pieces)) return [...squads];
  const { cols, rows } = cfg.board;
  const key = (c: number, r: number): string => `${c},${r}`;
  const pieceAt = new Map(pieces.map((p) => [key(p.col, p.row), p.piece]));
  const taken = new Set<string>();
  for (const s of squads) {
    if (s.col === null || s.row === null) continue;
    if (squadMayStandOn(s.unit, pieceAt.get(key(s.col, s.row)))) taken.add(key(s.col, s.row));
  }
  return squads.map((s) => {
    if (s.col === null || s.row === null) return s;
    if (squadMayStandOn(s.unit, pieceAt.get(key(s.col, s.row)))) return s;
    let best: { col: number; row: number; d: number } | undefined;
    for (let col = 0; col < cols; col++)
      for (let row = 0; row < rows; row++) {
        if (taken.has(key(col, row)) || !squadMayStandOn(s.unit, pieceAt.get(key(col, row)))) continue;
        const d = Math.max(Math.abs(col - (s.col as number)), Math.abs(row - (s.row as number)));
        if (!best || d < best.d) best = { col, row, d };
      }
    if (!best) return { ...s, col: null, row: null };
    taken.add(key(best.col, best.row));
    return { ...s, col: best.col, row: best.row };
  });
}
