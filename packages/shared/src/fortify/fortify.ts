/** Pure validation of a fortification edit (rule 1: the server runs this, the client previews it). */
import {
  FORTS,
  FORT_BATCH_BASE_SECONDS,
  FORT_KINDS,
  FORT_LIMITS,
  FORT_MAX_EDIT,
  FORT_MAX_SECONDS,
  FORT_MIN_CASTLE_LEVEL,
  type FortKind,
  type FortLimitGroup,
} from '../config/fortify.ts';
import type { ResourceCost, ResourceId } from '../config/resources.ts';
import { buildingCells, cellKey, GRID } from '../kingdom/capitalGrid.ts';

export interface FortCell {
  readonly col: number;
  readonly row: number;
}
export interface FortPiece extends FortCell {
  readonly kind: FortKind;
}
export interface FortEdit {
  /** Pieces to demolish at once (no refund). */
  readonly remove: readonly FortCell[];
  /** Pieces to build (timed). A wall_stone on a wall_wood cell upgrades it. */
  readonly place: readonly FortPiece[];
}

export type FortError =
  | 'fort_empty_edit'
  | 'fort_too_many'
  | 'fort_bad_cell'
  | 'fort_bad_kind'
  | 'fort_cell_taken'
  | 'fort_on_building'
  | 'fort_nothing_to_remove'
  | 'fort_needs_wall'
  | 'fort_limit'
  | 'fort_castle_level';

export type FortPlan =
  | {
      ok: true;
      /** Layout once the edit finishes (current − removed + placed). */
      layout: readonly FortPiece[];
      cost: ResourceCost;
      seconds: number;
    }
  | { ok: false; error: FortError };

const fail = (error: FortError): FortPlan => ({ ok: false, error });
export const isFortKind = (k: string): k is FortKind => (FORT_KINDS as readonly string[]).includes(k);
const inGrid = (c: number, r: number) =>
  Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < GRID && r < GRID;

/** How many pieces of a limit group the castle level allows. */
export function fortLimit(group: FortLimitGroup, castleLevel: number): number {
  const l = FORT_LIMITS[group];
  return l.base + l.perCastleLevel * castleLevel;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function planFortEdit(input: {
  current: readonly FortPiece[];
  edit: FortEdit;
  castleLevel: number;
  /** Cells that hold a building or a road right now (they move since M6 batch B). Default: the fixed slots. */
  blocked?: ReadonlySet<string>;
}): FortPlan {
  const { current, edit, castleLevel } = input;
  if (castleLevel < FORT_MIN_CASTLE_LEVEL) return fail('fort_castle_level');
  if (edit.remove.length === 0 && edit.place.length === 0) return fail('fort_empty_edit');
  if (edit.remove.length > FORT_MAX_EDIT || edit.place.length > FORT_MAX_EDIT) return fail('fort_too_many');

  const blocked = input.blocked ?? buildingCells();
  const layout = new Map<string, FortPiece>(current.map((p) => [cellKey(p.col, p.row), p]));

  for (const c of edit.remove) {
    if (!inGrid(c.col, c.row)) return fail('fort_bad_cell');
    if (!layout.delete(cellKey(c.col, c.row))) return fail('fort_nothing_to_remove');
  }

  const cost: Partial<Record<ResourceId, number>> = {};
  let seconds = FORT_BATCH_BASE_SECONDS;
  const placed = new Set<string>();
  for (const p of edit.place) {
    if (!inGrid(p.col, p.row)) return fail('fort_bad_cell');
    if (!isFortKind(p.kind)) return fail('fort_bad_kind');
    const key = cellKey(p.col, p.row);
    if (blocked.has(key)) return fail('fort_on_building');
    if (placed.has(key)) return fail('fort_cell_taken');
    placed.add(key);
    const def = FORTS[p.kind];
    const there = layout.get(key);
    if (there && there.kind !== def.replaces) return fail('fort_cell_taken');
    layout.set(key, { kind: p.kind, col: p.col, row: p.row });
    for (const [r, n] of Object.entries(def.cost) as [ResourceId, number][]) cost[r] = (cost[r] ?? 0) + n;
    seconds += def.buildSeconds;
  }

  // Snap rules and limits are checked on the final layout, so demolishing a wall that a gate hangs on is caught too.
  const counts: Partial<Record<FortLimitGroup, number>> = {};
  for (const p of layout.values()) {
    const def = FORTS[p.kind];
    counts[def.limitGroup] = (counts[def.limitGroup] ?? 0) + 1;
    if (def.snapTo) {
      const snapped = NEIGHBOURS.some(([dc, dr]) => {
        const n = layout.get(cellKey(p.col + dc, p.row + dr));
        return n !== undefined && def.snapTo?.includes(n.kind);
      });
      if (!snapped) return fail('fort_needs_wall');
    }
  }
  for (const group of Object.keys(FORT_LIMITS) as FortLimitGroup[]) {
    if ((counts[group] ?? 0) > fortLimit(group, castleLevel)) return fail('fort_limit');
  }

  return {
    ok: true,
    layout: [...layout.values()].sort((a, b) => a.row - b.row || a.col - b.col),
    cost,
    seconds: Math.min(seconds, FORT_MAX_SECONDS),
  };
}

/** The edit that turns `current` into `target` (used to apply a starter layout). */
export function diffLayout(current: readonly FortPiece[], target: readonly FortPiece[]): FortEdit {
  const cur = new Map(current.map((p) => [cellKey(p.col, p.row), p]));
  const tgt = new Map(target.map((p) => [cellKey(p.col, p.row), p]));
  const remove: FortCell[] = [];
  const place: FortPiece[] = [];
  for (const [key, c] of cur) {
    const t = tgt.get(key);
    if (!t) remove.push({ col: c.col, row: c.row });
    else if (t.kind !== c.kind) {
      if (FORTS[t.kind].replaces === c.kind) place.push(t);
      else {
        remove.push({ col: c.col, row: c.row });
        place.push(t);
      }
    }
  }
  for (const [key, t] of tgt) if (!cur.has(key)) place.push(t);
  return { remove, place };
}
