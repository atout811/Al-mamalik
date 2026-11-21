import { cellKey, GRID, type ApproachSide, type Cell, type FortPiece, type SiegeLog } from '@mamalik/shared';
import { CELL, PAD, type Point } from '../kingdom/townLayout.ts';
import type { SquadState } from './state.ts';

/** Local practice can supply the terrain pieces that aren't recorded in a v2 log. */
export type ReplayLog = SiegeLog & { readonly fieldPieces?: readonly FortPiece[] };

export function battleField(log: ReplayLog) {
  const margin = log.margin + PAD;
  const size = (GRID + margin * 2) * CELL;
  const origin = (col: number, row: number): Point => [(col + margin) * CELL, (row + margin) * CELL];
  const centre = (col: number, row: number): Point => origin(col + 0.5, row + 0.5);
  const positions: Cell[] = [...log.squads, ...log.structures, ...(log.field?.positions ?? [])];
  for (const e of log.events) if (e.type === 'move' || e.type === 'spawn') positions.push(e);
  const cols = positions.map((p) => p.col);
  const rows = positions.map((p) => p.row);
  const mid = (GRID - 1) / 2;
  const left = Math.min(mid, ...cols);
  const right = Math.max(mid, ...cols);
  const top = Math.min(mid, ...rows);
  const bottom = Math.max(mid, ...rows);
  return {
    margin,
    size,
    origin,
    centre,
    focus: centre((left + right) / 2, (top + bottom) / 2),
    width: Math.max(10, right - left + 4) * CELL,
    height: Math.max(13, bottom - top + 12) * CELL,
  };
}

const headings: Record<ApproachSide, Point> = { N: [0, 1], E: [-1, 0], S: [0, -1], W: [1, 0] };

export function battleHeading(side: ApproachSide, inward: boolean): Point {
  const [dc, dr] = headings[side];
  return inward ? [dc, dr] : [-dc, -dr];
}

/** Squads can share a cell. Space their sprites and counts within the same formation. */
export function squadSlots(squads: readonly SquadState[], falling: ReadonlySet<string>) {
  const cells = new Map<string, string[]>();
  for (const s of squads) {
    if (!s.visible && !falling.has(s.id)) continue;
    const key = cellKey(s.col, s.row);
    const ids = cells.get(key);
    if (ids) ids.push(s.id);
    else cells.set(key, [s.id]);
  }
  const slots = new Map<string, Point>();
  for (const ids of cells.values()) {
    const rows = Math.ceil(ids.length / 3);
    ids.forEach((id, i) => {
      const row = Math.floor(i / 3);
      const width = Math.min(3, ids.length - row * 3);
      slots.set(id, [((i % 3) - (width - 1) / 2) * 29, (row - (rows - 1) / 2) * 27]);
    });
  }
  return slots;
}

/** Older/public logs reveal a moat or trap only when an event identifies its cell. */
export function replayTerrain(log: ReplayLog) {
  const pieces = new Map<string, FortPiece>();
  const filledAt = new Map<string, number>();
  const revealedAt = new Map<string, number>();
  for (const { col, row } of log.field?.moat ?? []) {
    pieces.set(cellKey(col, row), { col, row, kind: 'moat' });
  }
  for (const piece of log.fieldPieces ?? []) {
    if (piece.kind === 'moat' || piece.kind === 'oil' || piece.kind === 'spikes')
      pieces.set(cellKey(piece.col, piece.row), piece);
  }
  for (const e of log.events) {
    if (e.type !== 'moat_filled' && e.type !== 'trap') continue;
    const { col, row } = e;
    const key = cellKey(col, row);
    if (e.type === 'moat_filled' && !filledAt.has(key)) filledAt.set(key, e.t);
    if (!pieces.has(key)) {
      pieces.set(key, { col, row, kind: e.type === 'trap' ? e.kind : 'moat' });
      if (e.type === 'trap') revealedAt.set(key, e.t);
    }
  }
  return { pieces: [...pieces.values()], filledAt, revealedAt };
}
