/**
 * Formations (GDD §8, step 8). Pure rules shared by the server (validation, filling templates at battle time)
 * and the client (the editor shows the same limits before it sends anything).
 *
 * - A formation is up to 8 squads `{unit, size, col, row}`; null col/row = reserve. Fort pieces belong to a
 *   defence formation only.
 * - A template is ratios and positions `{unit, share, col, row}`: `share` is the part of the garrison's soldiers
 *   of that unit that go into the squad. Filling it from a garrison rounds fairly; what is left becomes reserves.
 */
import { z } from 'zod';
import { BATTLE_SIM, ALL_SIM_UNITS, type SimPieceKind, type SimUnit } from '../config/battleSim.ts';
import {
  AUTO_CATAPULT_CELLS,
  AUTO_CAVALRY_CELLS,
  AUTO_TEMPLATE,
  FORMATION,
  squadMaxFor,
  type TemplateCellDef,
} from '../config/formation.ts';
import { placementProblem, relocateIllegalSquads, squadMayStandOn } from '../battle/placement.ts';
import type { SimFortPieceInput, SimSide, SimSquadInput } from '../battle/types.ts';
import type { SimCounts } from '../training/training.ts';

export type FormationKind = 'defence' | 'attack';

export interface FormationCell {
  readonly unit: SimUnit;
  readonly size: number;
  readonly col: number | null;
  readonly row: number | null;
}
export type FortPieceCell = SimFortPieceInput;
export type TemplateCell = TemplateCellDef;

export interface Formation {
  readonly cells: readonly FormationCell[];
  readonly fortPieces: readonly FortPieceCell[];
}

export type FormationError =
  | 'formation_too_many_squads'
  | 'formation_board_full'
  | 'formation_bad_cell'
  | 'formation_bad_size'
  | 'formation_not_enough_troops'
  | 'formation_bad_piece'
  | 'formation_bad_placement'
  | 'formation_empty';

const { cols, rows } = BATTLE_SIM.board;
const PIECES = Object.keys(BATTLE_SIM.pieces) as SimPieceKind[];

const onBoard = (c: { col: number | null; row: number | null }): boolean => c.col !== null && c.row !== null;
const inBounds = (col: number, row: number): boolean =>
  Number.isInteger(col) && Number.isInteger(row) && col >= 0 && col < cols && row >= 0 && row < rows;

/** Squads allowed on the board (the rest are reserves). */
export function boardSquadCap(kind: FormationKind, fortLevel = 0): number {
  if (kind === 'attack') return FORMATION.attackBoard;
  const levels = Object.keys(FORMATION.defenceBoard).map(Number);
  const top = Math.max(...levels.filter((l) => l <= fortLevel), 0);
  return FORMATION.defenceBoard[top] ?? FORMATION.defenceBoard[0] ?? 6;
}

/** Fort pieces a fort level gives (GDD §8). */
export function fortPieceAllowance(fortLevel: number): Partial<Record<SimPieceKind, number>> {
  return BATTLE_SIM.fortPieces[Math.max(0, Math.min(3, Math.floor(fortLevel)))] ?? {};
}

/** Soldiers in the formation, per unit. */
export function formationCounts(cells: readonly FormationCell[]): SimCounts {
  const out: SimCounts = {};
  for (const c of cells) out[c.unit] = (out[c.unit] ?? 0) + c.size;
  return out;
}

/** Soldiers of each unit not used by any squad. */
export function unassigned(cells: readonly FormationCell[], available: SimCounts): SimCounts {
  const used = formationCounts(cells);
  const out: SimCounts = {};
  for (const u of ALL_SIM_UNITS) {
    const left = (available[u] ?? 0) - (used[u] ?? 0);
    if (left > 0) out[u] = left;
  }
  return out;
}

export interface ValidateInput {
  readonly kind: FormationKind;
  readonly cells: readonly FormationCell[];
  readonly fortPieces?: readonly FortPieceCell[];
  /** The garrison (defence) or the army (attack). */
  readonly available: SimCounts;
  readonly fortLevel?: number;
  readonly combatV2?: boolean;
  readonly combatV3?: boolean;
  readonly combatV4?: boolean;
}

/** Checks a formation a player wants to save. Returns the problem, or null when fine. */
export function validateFormation(f: ValidateInput): FormationError | null {
  const { kind, cells } = f;
  const pieces = f.fortPieces ?? [];
  if (cells.length > (f.combatV4 ? FORMATION.deploymentCells : FORMATION.maxSquads))
    return 'formation_too_many_squads';
  const taken = new Set<string>();
  let board = 0;
  for (const c of cells) {
    if (!ALL_SIM_UNITS.includes(c.unit)) return 'formation_bad_cell';
    if (f.combatV2 !== undefined || f.combatV3 !== undefined || f.combatV4 !== undefined) {
      if (c.unit === 'catapult' && !f.combatV2 && !f.combatV3 && !f.combatV4) return 'formation_bad_cell';
      if (c.unit === 'cavalry' && !f.combatV3 && !f.combatV4) return 'formation_bad_cell';
    }
    if (!Number.isSafeInteger(c.size) || c.size < 1 || (!f.combatV4 && c.size > squadMaxFor(c.unit)))
      return 'formation_bad_size';
    // A squad under the minimum is only allowed as the last few of its unit: every other squad of it is full.
    if (
      !f.combatV4 &&
      c.size < FORMATION.squadMin &&
      cells.some((o) => o !== c && o.unit === c.unit && o.size < squadMaxFor(c.unit))
    )
      return 'formation_bad_size';
    if ((c.col === null) !== (c.row === null)) return 'formation_bad_cell';
    if (c.col === null || c.row === null) {
      if (f.combatV4) return 'formation_bad_cell';
      continue;
    }
    if (!inBounds(c.col, c.row)) return 'formation_bad_cell';
    const key = `${c.col},${c.row}`;
    if (taken.has(key)) return 'formation_bad_cell';
    taken.add(key);
    board += 1;
  }
  if (!f.combatV4 && board > boardSquadCap(kind, f.fortLevel ?? 0)) return 'formation_board_full';
  if (kind === 'attack' && board === 0) return 'formation_empty';
  const used = formationCounts(cells);
  for (const u of ALL_SIM_UNITS)
    if ((used[u] ?? 0) > (f.available[u] ?? 0)) return 'formation_not_enough_troops';
  if (pieces.length && kind === 'attack') return 'formation_bad_piece';
  const allowance = fortPieceAllowance(f.fortLevel ?? 0);
  const count: Partial<Record<SimPieceKind, number>> = {};
  const pieceCells = new Set<string>();
  for (const p of pieces) {
    if (!PIECES.includes(p.piece) || !inBounds(p.col, p.row)) return 'formation_bad_piece';
    if (!FORMATION.pieceCols[p.piece].includes(p.col)) return 'formation_bad_piece';
    count[p.piece] = (count[p.piece] ?? 0) + 1;
    if ((count[p.piece] ?? 0) > (allowance[p.piece] ?? 0)) return 'formation_bad_piece';
    const key = `${p.col},${p.row}`;
    if (pieceCells.has(key)) return 'formation_bad_piece';
    pieceCells.add(key);
  }
  // Only archers stand on a tower; nobody stands on a wall (GDD §8).
  if (placementProblem(cells, pieces)) return 'formation_bad_placement';
  return null;
}

/** Splits `total` by `shares` with largest-remainder rounding: the parts sum to round(total × Σshares). */
export function fairSplit(total: number, shares: readonly number[]): number[] {
  const sum = shares.reduce((s, x) => s + x, 0);
  const scale = sum > 1 ? 1 / sum : 1;
  const exact = shares.map((s) => total * s * scale);
  const parts = exact.map((x) => Math.floor(x + 1e-9));
  let left = Math.round(total * Math.min(1, sum)) - parts.reduce((s, x) => s + x, 0);
  const order = exact
    .map((x, i) => ({ i, r: x - Math.floor(x + 1e-9) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    parts[i] = (parts[i] ?? 0) + 1;
    left -= 1;
  }
  return parts;
}

/**
 * Fills a template from a garrison. Template order is priority: the first squads get the board, squads past
 * the board cap become reserves, template squads smaller than `squadMin` are not formed. Soldiers left over fill
 * squads (largest stack first) while there is room; the last few of a unit join a squad of theirs with room, or
 * stand as a small squad. With full deployment (V4), every soldier starts on the board.
 */
export function expandTemplate(
  template: readonly TemplateCell[],
  garrison: SimCounts,
  opts: {
    kind: FormationKind;
    fortLevel?: number;
    fullDeployment?: boolean;
    fortPieces?: readonly FortPieceCell[];
  },
): FormationCell[] {
  const limit = FORMATION.maxSquads;
  const sizes = new Array<number>(template.length).fill(0);
  for (const u of ALL_SIM_UNITS) {
    // Too few soldiers for every squad of this unit: drop the squads farthest from the front middle and give
    // their share to the rest, so a small garrison makes one full squad instead of none.
    let idx = template.map((c, i) => (c.unit === u ? i : -1)).filter((i) => i >= 0);
    const total = Math.min(
      1,
      idx.reduce((n, i) => n + (template[i]?.share ?? 0), 0),
    );
    const n = garrison[u] ?? 0;
    for (;;) {
      if (!idx.length) break;
      const raw = idx.map((i) => template[i]?.share ?? 0);
      const sum = raw.reduce((x, y) => x + y, 0) || 1;
      const parts = fairSplit(
        n,
        raw.map((r) => (r / sum) * total),
      );
      if (idx.length > 1 && parts.some((x) => x < FORMATION.squadMin)) {
        const worst = [...idx].sort((x, y) => cellRank(template[y]) - cellRank(template[x]))[0];
        idx = idx.filter((i) => i !== worst);
        continue;
      }
      idx.forEach(
        (i, k) =>
          (sizes[i] = opts.fullDeployment ? (parts[k] ?? 0) : Math.min(squadMaxFor(u), parts[k] ?? 0)),
      );
      break;
    }
  }
  if (opts.fullDeployment) {
    return deployFormation(
      template.map(({ unit, col, row }, i) => ({ unit, col, row, size: sizes[i] ?? 0 })),
      garrison,
      opts.fortPieces,
    );
  }
  const cap = boardSquadCap(opts.kind, opts.fortLevel ?? 0);
  const taken = new Set<string>();
  const out: FormationCell[] = [];
  let board = 0;
  template.forEach((c, i) => {
    const size = sizes[i] ?? 0;
    if (size < FORMATION.squadMin || out.length >= limit) return;
    const key = `${c.col},${c.row}`;
    if (board < cap && inBounds(c.col, c.row) && !taken.has(key)) {
      taken.add(key);
      board += 1;
      out.push({ unit: c.unit, size, col: c.col, row: c.row });
    } else {
      out.push({ unit: c.unit, size, col: null, row: null });
    }
  });
  // Leftovers: the board fills first (front column, middle rows first); only what is past the board cap waits
  // in reserve.
  const free = BOARD_ORDER.filter((c) => !taken.has(`${c.col},${c.row}`));
  const left = unassigned(out, garrison);
  while (out.length < limit) {
    const best = ALL_SIM_UNITS.filter((u) => (left[u] ?? 0) >= FORMATION.squadMin).sort(
      (a, b) => (left[b] ?? 0) - (left[a] ?? 0),
    )[0];
    if (!best) break;
    const size = Math.min(squadMaxFor(best), left[best] ?? 0);
    const cell = board < cap ? free.shift() : undefined;
    if (cell) board += 1;
    out.push({ unit: best, size, col: cell?.col ?? null, row: cell?.row ?? null });
    left[best] = (left[best] ?? 0) - size;
  }
  // The last few of a unit (under a squad's minimum) still fight: they join a squad of their unit with room, or
  // stand as a small squad of their own while there is room for squads.
  for (const u of ALL_SIM_UNITS) {
    let n = left[u] ?? 0;
    for (let i = 0; n > 0 && i < out.length; i++) {
      const c = out[i];
      if (!c || c.unit !== u || c.size >= squadMaxFor(u)) continue;
      const add = Math.min(n, squadMaxFor(u) - c.size);
      out[i] = { ...c, size: c.size + add };
      n -= add;
    }
    if (n > 0 && out.length < limit) {
      const cell = board < cap ? free.shift() : undefined;
      if (cell) board += 1;
      out.push({ unit: u, size: n, col: cell?.col ?? null, row: cell?.row ?? null });
    }
  }
  // Squads in reserve while the board still has room step onto it.
  for (let i = 0; i < out.length && board < cap; i++) {
    const c = out[i];
    if (!c || c.col !== null) continue;
    const cell = free.shift();
    if (!cell) break;
    out[i] = { ...c, col: cell.col, row: cell.row };
    board += 1;
  }
  return out;
}

/**
 * Builds the V4 starting line from the complete roster. Saved positions take priority.
 * Standard-size squads take free tiles first. Once they fill up, divide extra troops among
 * their type's squads. With at least ten ground tiles and seven unit types, a duplicate
 * can always give up a ground tile for a missing type or the home guard.
 */
export function deployFormation(
  cells: readonly FormationCell[],
  roster: SimCounts,
  pieces: readonly FortPieceCell[] = [],
  homeGuard = 0,
): FormationCell[] {
  const placed = new Map<string, FormationCell>();
  const key = ({ col, row }: { col: number | null; row: number | null }) => `${col},${row}`;
  const pieceAt = new Map(pieces.map((p) => [key(p), p.piece]));
  const legal = (unit: SimUnit, cell: { col: number | null; row: number | null }) =>
    squadMayStandOn(unit, pieceAt.get(key(cell)));
  const orderFor = (unit: SimUnit) =>
    unit === 'archer' || unit === 'healer' || unit === 'catapult' ? BACK_ORDER : BOARD_ORDER;
  const freeFor = (unit: SimUnit) => orderFor(unit).find((c) => legal(unit, c) && !placed.has(key(c)));
  let guardCell: { col: number | null; row: number | null } | undefined;
  const makeRoom = (unit: SimUnit) => {
    const free = freeFor(unit);
    if (free) return free;
    const duplicate = [...placed.values()]
      .reverse()
      .find(
        (s) =>
          key(s) !== (guardCell && key(guardCell)) &&
          legal(unit, s) &&
          [...placed.values()].some(
            (o) => o !== s && key(o) !== (guardCell && key(guardCell)) && o.unit === s.unit,
          ),
      );
    if (!duplicate) throw new Error('No legal starting cell for a battle unit');
    placed.delete(key(duplicate));
    return duplicate;
  };

  for (const cell of fitToGarrison(cells, roster)) {
    if (cell.col === null || cell.row === null || !inBounds(cell.col, cell.row)) continue;
    if (!legal(cell.unit, cell) || placed.has(key(cell))) continue;
    const size = Math.min(cell.size, squadMaxFor(cell.unit));
    placed.set(key(cell), { ...cell, size });
  }

  if (homeGuard > 0) {
    guardCell = makeRoom('levy');
    // The guard uses its own cell, but remains separate from the paid roster.
    placed.set(key(guardCell), { ...guardCell, unit: 'levy', size: homeGuard });
  }

  // Deleting a duplicate to make room returns its men to the pool.
  const paid = () => [...placed].filter(([k]) => k !== (guardCell && key(guardCell))).map(([, s]) => s);
  for (const unit of ALL_SIM_UNITS) {
    if (!(roster[unit] ?? 0) || paid().some((s) => s.unit === unit)) continue;
    const cell = makeRoom(unit);
    placed.set(key(cell), { ...cell, unit, size: Math.min(roster[unit] ?? 0, squadMaxFor(unit)) });
  }

  const counts = formationCounts(paid());
  for (const unit of ALL_SIM_UNITS) {
    let remaining = (roster[unit] ?? 0) - (counts[unit] ?? 0);
    for (const squad of paid()) {
      if (squad.unit !== unit || remaining <= 0) continue;
      const add = Math.min(remaining, squadMaxFor(unit) - squad.size);
      placed.set(key(squad), { ...squad, size: squad.size + add });
      remaining -= add;
    }
    for (let cell = freeFor(unit); remaining > 0 && cell; cell = freeFor(unit)) {
      const size = Math.min(remaining, squadMaxFor(unit));
      placed.set(key(cell), { ...cell, unit, size });
      remaining -= size;
    }
    if (remaining > 0) {
      const squads = paid().filter((s) => s.unit === unit);
      const extra = fairSplit(
        remaining,
        squads.map(() => 1 / squads.length),
      );
      squads.forEach((s, i) => placed.set(key(s), { ...s, size: s.size + (extra[i] ?? 0) }));
    }
  }
  const out = paid();
  if (guardCell) {
    const guard = placed.get(key(guardCell));
    if (guard) out.push(guard);
  }
  return out;
}

/** Rows from the middle out; the board in fill order: front column first, middle rows first. */
const ROW_ORDER = [2, 1, 3, 0, 4].filter((r) => r < rows);
const BOARD_ORDER: readonly { col: number; row: number }[] = Array.from({ length: cols }, (_, col) =>
  ROW_ORDER.map((row) => ({ col, row })),
).flat();
const BACK_ORDER = [...BOARD_ORDER].sort((a, b) => b.col - a.col);
const cellRank = (c: { col: number; row: number } | undefined): number =>
  c ? c.col * rows + ROW_ORDER.indexOf(c.row) : Infinity;

/** The auto template with the catapult cells after its centre front squad (priority order). */
const withCatapults = (base: readonly TemplateCell[]): TemplateCell[] => [
  ...base.slice(0, 3),
  AUTO_CATAPULT_CELLS[0] as TemplateCell,
  ...base.slice(3),
  AUTO_CATAPULT_CELLS[1] as TemplateCell,
];

/**
 * The built-in formation for a garrison (a region whose owner set none). Squads keep their column, but in each
 * column they slide toward the middle rows when some are missing.
 */
export function autoFormation(
  garrison: SimCounts,
  fortLevel = 0,
  kind: FormationKind = 'defence',
  options: { fullDeployment?: boolean; fortPieces?: readonly FortPieceCell[] } = {},
): FormationCell[] {
  let template = (garrison.catapult ?? 0) > 0 ? withCatapults(AUTO_TEMPLATE) : AUTO_TEMPLATE;
  if ((garrison.cavalry ?? 0) > 0) {
    template = [
      ...template.slice(0, 3),
      AUTO_CAVALRY_CELLS[0] as TemplateCell,
      ...template.slice(3),
      AUTO_CAVALRY_CELLS[1] as TemplateCell,
    ];
  }
  const out = expandTemplate(template, garrison, { kind, fortLevel, ...options });
  if (options.fullDeployment) return out;
  for (let col = 0; col < cols; col++) {
    const here = out
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.col === col && c.row !== null)
      .sort((a, b) => ROW_ORDER.indexOf(a.c.row ?? 0) - ROW_ORDER.indexOf(b.c.row ?? 0));
    here.forEach(({ c, i }, k) => (out[i] = { ...c, row: ROW_ORDER[k] ?? c.row }));
  }
  return out;
}

/**
 * Turns a formation into a template: board squads only (reserves come back from the leftovers), each as its
 * share of the garrison's soldiers of that unit. Shares are floored to 3 decimals so they never sum past 1.
 */
export function templateFromFormation(
  cells: readonly FormationCell[],
  garrison: SimCounts,
  fullDeployment = false,
): TemplateCell[] {
  const out: TemplateCell[] = [];
  const totals = formationCounts(cells);
  for (const c of cells) {
    if (c.col === null || c.row === null) continue;
    const of = Math.max(garrison[c.unit] ?? 0, totals[c.unit] ?? 0, 1);
    const share = fullDeployment ? c.size / of : Math.max(0.001, Math.floor((c.size / of) * 1000) / 1000);
    out.push({ unit: c.unit, share: Math.min(1, share), col: c.col, row: c.row });
  }
  return out;
}

/** Checks a template's cells: up to 8 squads, distinct cells on the board, shares per unit summing to ≤ 1. */
export function validateTemplate(
  cells: readonly TemplateCell[],
  opts?: { readonly combatV2?: boolean; readonly combatV3?: boolean; readonly combatV4?: boolean },
): 'formation_bad_cell' | null {
  if (cells.length > (opts?.combatV4 ? FORMATION.deploymentCells : FORMATION.maxSquads))
    return 'formation_bad_cell';
  const taken = new Set<string>();
  const sum: SimCounts = {};
  for (const c of cells) {
    if (!ALL_SIM_UNITS.includes(c.unit) || !inBounds(c.col, c.row)) return 'formation_bad_cell';
    if (opts && (opts.combatV2 !== undefined || opts.combatV3 !== undefined || opts.combatV4 !== undefined)) {
      if (c.unit === 'catapult' && !opts.combatV2 && !opts.combatV3 && !opts.combatV4)
        return 'formation_bad_cell';
      if (c.unit === 'cavalry' && !opts.combatV3 && !opts.combatV4) return 'formation_bad_cell';
    }
    if (!(c.share > 0 && c.share <= 1)) return 'formation_bad_cell';
    const key = `${c.col},${c.row}`;
    if (taken.has(key)) return 'formation_bad_cell';
    taken.add(key);
    sum[c.unit] = (sum[c.unit] ?? 0) + c.share;
  }
  for (const u of ALL_SIM_UNITS) if ((sum[u] ?? 0) > 1 + 1e-6) return 'formation_bad_cell';
  return null;
}

/**
 * The saved formation against what stands there now (soldiers die, move away or starve between saving and the
 * battle). Each unit over its count shrinks from its last squad back (reserves go first); empty squads leave.
 */
export function fitToGarrison(cells: readonly FormationCell[], garrison: SimCounts): FormationCell[] {
  const sizes = cells.map((c) => c.size);
  for (const u of ALL_SIM_UNITS) {
    let over = (formationCounts(cells)[u] ?? 0) - (garrison[u] ?? 0);
    if (over <= 0) continue;
    const idx = cells
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => c.unit === u)
      .sort((a, b) => Number(onBoard(a.c)) - Number(onBoard(b.c)) || b.i - a.i)
      .map(({ i }) => i);
    for (const i of idx) {
      if (over <= 0) break;
      const cut = Math.min(over, sizes[i] ?? 0);
      sizes[i] = (sizes[i] ?? 0) - cut;
      over -= cut;
    }
  }
  const fitted = cells.map((c, i) => ({ ...c, size: sizes[i] ?? 0 })).filter((c) => c.size > 0);
  return fitted;
}

/** Keeps the fort pieces the current fort level still allows (a burned fort loses pieces), in order. */
export function fitFortPieces(pieces: readonly FortPieceCell[], fortLevel: number): FortPieceCell[] {
  const allowance = fortPieceAllowance(fortLevel);
  const used: Partial<Record<SimPieceKind, number>> = {};
  const cells = new Set<string>();
  return pieces.filter((p) => {
    const key = `${p.col},${p.row}`;
    if (!inBounds(p.col, p.row) || !FORMATION.pieceCols[p.piece].includes(p.col) || cells.has(key))
      return false;
    if ((used[p.piece] ?? 0) >= (allowance[p.piece] ?? 0)) return false;
    used[p.piece] = (used[p.piece] ?? 0) + 1;
    cells.add(key);
    return true;
  });
}

/**
 * The sim's input for a formation. Orders are `auto` in this loop. Squads that stand where the fort rules forbid
 * (legacy data, or a piece placed under a squad) are moved by `relocateIllegalSquads` so a battle never fails.
 */
export function formationToSimSide(f: Formation): SimSide {
  const squads: SimSquadInput[] = relocateIllegalSquads(
    f.cells.filter((c) => c.size >= 1),
    f.fortPieces,
  ).map((c) => ({ unit: c.unit, size: c.size, col: c.col, row: c.row, order: 'auto' }));
  return f.fortPieces.length ? { squads, fortPieces: f.fortPieces.map((p) => ({ ...p })) } : { squads };
}

// ------------------------------------------------------------------------------------------- commands

const Col = z
  .number()
  .int()
  .min(0)
  .max(cols - 1);
const Row = z
  .number()
  .int()
  .min(0)
  .max(rows - 1);

export const FormationCellSchema = z.strictObject({
  unit: z.enum(ALL_SIM_UNITS),
  size: z.number().int().min(1), // ruleset and roster limits are checked by validateFormation
  col: Col.nullable(),
  row: Row.nullable(),
});
export const FortPieceSchema = z.strictObject({
  piece: z.enum(['fence', 'wall', 'tower']),
  col: Col,
  row: Row,
});
export const TemplateCellSchema = z.strictObject({
  unit: z.enum(ALL_SIM_UNITS),
  share: z.number().gt(0).max(1),
  col: Col,
  row: Row,
});

/** Set a region's defence formation by hand (unlinks it from its template). */
export const SetFormationCommand = z.strictObject({
  cells: z.array(FormationCellSchema).max(FORMATION.deploymentCells),
  fortPieces: z
    .array(FortPieceSchema)
    .max(cols * rows)
    .default([]),
});
export type SetFormationCommand = z.infer<typeof SetFormationCommand>;

/** Set a marching army's attack formation. */
export const SetAttackFormationCommand = z.strictObject({
  cells: z.array(FormationCellSchema).min(1).max(FORMATION.deploymentCells),
});
export type SetAttackFormationCommand = z.infer<typeof SetAttackFormationCommand>;

const TemplateName = z.string().trim().min(1).max(FORMATION.templateNameMax);

export const CreateTemplateCommand = z.strictObject({
  name: TemplateName,
  kind: z.enum(['defence', 'attack']).default('defence'),
  isDefault: z.boolean().default(false),
  cells: z.array(TemplateCellSchema).max(FORMATION.deploymentCells),
});
export type CreateTemplateCommand = z.infer<typeof CreateTemplateCommand>;

export const UpdateTemplateCommand = z.strictObject({
  name: TemplateName.optional(),
  isDefault: z.boolean().optional(),
  cells: z.array(TemplateCellSchema).max(FORMATION.deploymentCells).optional(),
});
export type UpdateTemplateCommand = z.infer<typeof UpdateTemplateCommand>;

export const LinkTemplateCommand = z.strictObject({
  /** Null unlinks: the region keeps its current squads, set by hand from now on. */
  templateId: z.string().uuid().nullable(),
  /** Fort pieces to keep with the link (pieces are per region, not part of a template). */
  fortPieces: z
    .array(FortPieceSchema)
    .max(cols * rows)
    .optional(),
});
export type LinkTemplateCommand = z.infer<typeof LinkTemplateCommand>;

// ------------------------------------------------------------------------------------------- views

export interface FormationTemplateView {
  readonly id: string;
  readonly slot: number;
  readonly name: string;
  readonly kind: FormationKind;
  readonly isDefault: boolean;
  readonly cells: readonly TemplateCell[];
  /** Regions linked to it. */
  readonly linked: number;
}

export interface RegionFormationView {
  readonly regionId: string;
  readonly regionName: string;
  /** Arena terrain the battle here would be fought on. */
  readonly terrain: 'plain' | 'forest' | 'mountain' | 'river';
  readonly fortLevel: number;
  readonly barracksLevel: number;
  readonly garrison: SimCounts;
  /** Free home-guard levy that would stand in (GDD §8, "حرس"); 0 when the garrison is big enough. */
  readonly homeGuard: number;
  /** What would fight now: the saved formation fitted to the garrison (or filled from its template). */
  readonly cells: readonly FormationCell[];
  readonly fortPieces: readonly FortPieceCell[];
  /** `saved` = set by hand, `template` = filled from `templateId`, `auto` = nothing set yet (built-in). */
  readonly source: 'saved' | 'template' | 'auto';
  readonly templateId: string | null;
  readonly templates: readonly FormationTemplateView[];
}

const PIECE_HOMES: Readonly<Record<SimPieceKind, readonly (readonly [number, number])[]>> = {
  fence: [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 0],
    [0, 4],
  ],
  wall: [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 0],
    [0, 4],
  ],
  tower: [
    [1, 2],
    [1, 1],
    [1, 3],
    [2, 2],
    [1, 0],
    [1, 4],
  ],
};

/**
 * Every piece the fort gives stands somewhere: the saved ones the fort still allows keep their cells, the rest
 * go to their home cells (front line for fences and walls, behind the middle for towers).
 */
export function placeFortPieces(saved: readonly FortPieceCell[], fortLevel: number): FortPieceCell[] {
  const out = fitFortPieces(saved, fortLevel);
  const allowance = fortPieceAllowance(fortLevel);
  for (const kind of PIECES) {
    let missing = (allowance[kind] ?? 0) - out.filter((p) => p.piece === kind).length;
    for (const [col, row] of PIECE_HOMES[kind]) {
      if (missing <= 0) break;
      if (out.some((p) => p.col === col && p.row === row)) continue;
      out.push({ piece: kind, col, row });
      missing -= 1;
    }
  }
  return out;
}
