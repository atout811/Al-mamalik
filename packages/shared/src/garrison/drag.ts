/**
 * Drag-to-defend state: squads (one per unit type) move between the wall, the gate and the reserve.
 * `ordersFromDrag` is what the client sends to the garrison command, so the board and the API agree.
 */
import type { UnitCounts } from '../army/march.ts';
import { UNIT_IDS, type UnitId } from '../config/units.ts';
import type { DefenceRuleId } from '../config/garrison.ts';
import type { FortPiece } from '../fortify/fortify.ts';
import {
  garrisonCapacity,
  unitsTotal,
  validateGarrison,
  type GarrisonError,
  type GarrisonOrders,
} from './garrison.ts';

export type DefenceZone = 'wall' | 'gate' | 'reserve';
export interface DragBoard {
  wall: UnitCounts;
  gate: UnitCounts;
}

/** Board from the saved orders, clamped to the troops that are really there. */
export function boardFromOrders(
  stationed: UnitCounts,
  saved: { wall: UnitCounts; gate: UnitCounts },
): DragBoard {
  const wall: Partial<Record<UnitId, number>> = {};
  const gate: Partial<Record<UnitId, number>> = {};
  for (const id of UNIT_IDS) {
    let left = stationed[id] ?? 0;
    const w = Math.min(left, saved.wall[id] ?? 0);
    left -= w;
    const g = Math.min(left, saved.gate[id] ?? 0);
    if (w > 0) wall[id] = w;
    if (g > 0) gate[id] = g;
  }
  return { wall, gate };
}

export const zoneCount = (
  board: DragBoard,
  stationed: UnitCounts,
  zone: DefenceZone,
  unit: UnitId,
): number =>
  zone === 'reserve'
    ? Math.max(0, (stationed[unit] ?? 0) - (board.wall[unit] ?? 0) - (board.gate[unit] ?? 0))
    : (board[zone][unit] ?? 0);

/**
 * Moves up to `n` troops of one unit type between zones. Wall and gate are capped by `cap`; the move is
 * clipped (never rejected) so a drop always lands as many troops as fit.
 */
export function moveSquad(
  board: DragBoard,
  stationed: UnitCounts,
  cap: { wall: number; gate: number },
  unit: UnitId,
  from: DefenceZone,
  to: DefenceZone,
  n: number,
): DragBoard {
  if (from === to || n <= 0) return board;
  let k = Math.min(Math.floor(n), zoneCount(board, stationed, from, unit));
  if (to !== 'reserve') k = Math.min(k, Math.max(0, cap[to] - unitsTotal(board[to])));
  if (k <= 0) return board;
  const next: { wall: Partial<Record<UnitId, number>>; gate: Partial<Record<UnitId, number>> } = {
    wall: { ...board.wall },
    gate: { ...board.gate },
  };
  if (from !== 'reserve') next[from][unit] = (next[from][unit] ?? 0) - k;
  if (to !== 'reserve') next[to][unit] = (next[to][unit] ?? 0) + k;
  return next;
}

export function ordersFromDrag(board: DragBoard, rule: DefenceRuleId): GarrisonOrders {
  const clean = (u: UnitCounts): UnitCounts =>
    Object.fromEntries(UNIT_IDS.filter((id) => (u[id] ?? 0) > 0).map((id) => [id, u[id] as number]));
  return { wall: clean(board.wall), gate: clean(board.gate), rule };
}

/** Capacity + validity of a board, for the meters shown while dragging. */
export function checkBoard(
  board: DragBoard,
  rule: DefenceRuleId,
  stationed: UnitCounts,
  pieces: readonly Pick<FortPiece, 'kind'>[],
): { cap: { wall: number; gate: number }; error: GarrisonError | null } {
  const res = validateGarrison({ ...board, rule, stationed, pieces });
  return { cap: garrisonCapacity(pieces), error: res.ok ? null : res.error };
}
