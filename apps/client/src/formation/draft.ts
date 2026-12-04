/**
 * The formation editor's working copy (pure). The scene draws it; every gesture goes through one of these
 * functions, which return the next draft or the reason it can't happen (shown as an in-game toast).
 */
import {
  boardSquadCap,
  type FormationKind,
  FORMATION,
  SIM_UNITS,
  unassigned,
  type FormationCell,
  type FortPieceCell,
  type SimCounts,
  type SimUnit,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';

export interface Draft {
  readonly cells: readonly FormationCell[];
  readonly fortPieces: readonly FortPieceCell[];
}

export interface DraftContext {
  readonly garrison: SimCounts;
  readonly fortLevel: number;
  /** Attack boards hold more squads and no fort pieces (step 9). */
  readonly kind?: FormationKind;
}

export type Cell = { readonly col: number; readonly row: number };
export type DraftResult = { ok: true; draft: Draft; index?: number } | { ok: false; why: string };

const ok = (draft: Draft, index?: number): DraftResult => ({
  ok: true,
  draft,
  ...(index !== undefined && { index }),
});
const no = (why: string): DraftResult => ({ ok: false, why });

export const boardCount = (d: Draft): number => d.cells.filter((c) => c.col !== null).length;
export const reserveCount = (d: Draft): number => d.cells.filter((c) => c.col === null).length;
export const remaining = (d: Draft, ctx: DraftContext): SimCounts => unassigned(d.cells, ctx.garrison);
export const garrisonTotal = (g: SimCounts): number => SIM_UNITS.reduce((n, u) => n + (g[u] ?? 0), 0);
export const squadAt = (d: Draft, c: Cell): number =>
  d.cells.findIndex((s) => s.col === c.col && s.row === c.row);
export const pieceAt = (d: Draft, c: Cell): number =>
  d.fortPieces.findIndex((p) => p.col === c.col && p.row === c.row);
export const sameDraft = (a: Draft, b: Draft): boolean => JSON.stringify(a) === JSON.stringify(b);
export const sameSquads = (a: Draft, b: Draft): boolean =>
  JSON.stringify(a.cells) === JSON.stringify(b.cells);

/** Why a tray card can't make a squad now, or null. */
export function trayBlocked(d: Draft, ctx: DraftContext, unit: SimUnit): string | null {
  const left = remaining(d, ctx)[unit] ?? 0;
  if (left < 1) return 'مفيش جنود كفاية من النوع ده';
  // The last few of a unit (under a squad's minimum) make a small squad only when its other squads are full.
  if (left < FORMATION.squadMin && d.cells.some((c) => c.unit === unit && c.size < FORMATION.squadMax))
    return 'زوّد الفرقة اللي عندك من النوع ده';
  if (d.cells.length >= FORMATION.maxSquads) return `وصلت لـ ${arDigits(FORMATION.maxSquads)} فرق`;
  return null;
}

/** A new squad from the tray, on a cell or (null) in the reserve. Default size, or what is left. */
export function addSquad(d: Draft, ctx: DraftContext, unit: SimUnit, at: Cell | null): DraftResult {
  const blocked = trayBlocked(d, ctx, unit);
  if (blocked) return no(blocked);
  if (at && squadAt(d, at) >= 0) return no('الخانة دي فيها فرقة');
  if (at && boardCount(d) >= boardSquadCap(ctx.kind ?? 'defence', ctx.fortLevel))
    return no('الساحة مليانة، حطها في الاحتياط');
  const size = Math.min(FORMATION.squadDefault, remaining(d, ctx)[unit] ?? 0, FORMATION.squadMax);
  const cell: FormationCell = { unit, size, col: at?.col ?? null, row: at?.row ?? null };
  return ok({ ...d, cells: [...d.cells, cell] }, d.cells.length);
}

/** Moves a squad to a cell (swapping with a squad standing there) or (null) to the reserve. */
export function moveSquad(d: Draft, ctx: DraftContext, index: number, to: Cell | null): DraftResult {
  const s = d.cells[index];
  if (!s) return no('الفرقة مش موجودة');
  const cells = [...d.cells];
  if (!to) {
    cells[index] = { ...s, col: null, row: null };
    return ok({ ...d, cells }, index);
  }
  const other = squadAt(d, to);
  if (other === index) return ok(d, index);
  if (other >= 0) {
    const o = cells[other];
    if (o) cells[other] = { ...o, col: s.col, row: s.row };
  } else if (s.col === null && boardCount(d) >= boardSquadCap(ctx.kind ?? 'defence', ctx.fortLevel)) {
    return no('الساحة مليانة: الحصن بيشيل كده بس');
  }
  cells[index] = { ...s, col: to.col, row: to.row };
  return ok({ ...d, cells }, index);
}

/** Smallest and largest size this squad can take now. */
export function sizeRange(d: Draft, ctx: DraftContext, index: number): { min: number; max: number } {
  const s = d.cells[index];
  if (!s) return { min: FORMATION.squadMin, max: FORMATION.squadMin };
  const free = remaining(d, ctx)[s.unit] ?? 0;
  const most = Math.min(FORMATION.squadMax, s.size + free);
  // Fewer than a squad's minimum of this unit in all: the squad is just those few.
  const min = Math.min(FORMATION.squadMin, most);
  return { min, max: Math.max(min, most) };
}

export function resizeSquad(d: Draft, ctx: DraftContext, index: number, size: number): DraftResult {
  const s = d.cells[index];
  if (!s) return no('الفرقة مش موجودة');
  const { min, max } = sizeRange(d, ctx, index);
  const next = Math.max(min, Math.min(max, Math.round(size)));
  const cells = [...d.cells];
  cells[index] = { ...s, size: next };
  return ok({ ...d, cells }, index);
}

export function removeSquad(d: Draft, index: number): Draft {
  return { ...d, cells: d.cells.filter((_, i) => i !== index) };
}

/** Moves a fort piece to an allowed cell, swapping with a piece standing there. */
export function movePiece(d: Draft, index: number, to: Cell): DraftResult {
  const p = d.fortPieces[index];
  if (!p) return no('القطعة مش موجودة');
  if (!FORMATION.pieceCols[p.piece].includes(to.col))
    return no(p.piece === 'fence' ? 'السياج مكانه الصف الأمامي بس' : 'مينفعش هنا');
  const pieces = [...d.fortPieces];
  const other = pieceAt(d, to);
  if (other >= 0 && other !== index) {
    const o = pieces[other];
    if (!o || !FORMATION.pieceCols[o.piece].includes(p.col)) return no('مينفعش تبدّلهم');
    pieces[other] = { ...o, col: p.col, row: p.row };
  }
  pieces[index] = { ...p, col: to.col, row: to.row };
  return ok({ ...d, fortPieces: pieces }, index);
}

/** Cells a dragged piece may land on. */
export function pieceTargets(d: Draft, index: number, cols: number, rows: number): Cell[] {
  const p = d.fortPieces[index];
  if (!p) return [];
  const out: Cell[] = [];
  for (let col = 0; col < cols; col++)
    for (let row = 0; row < rows; row++)
      if (FORMATION.pieceCols[p.piece].includes(col)) out.push({ col, row });
  return out;
}
