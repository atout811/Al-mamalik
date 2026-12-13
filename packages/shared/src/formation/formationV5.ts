/**
 * Combat V5 formations (GDD §8 free-form deployment). Pure rules shared by the server and the client.
 *
 * A V5 formation is a list of squads `{unit, size, x, y}` in fine arena cells (the squad centre; see
 * `battle/v5`), plus the defender's fort pieces `{piece, x, y}`. Geometry comes from the region's arena
 * (`arenaForRegion`), so what is legal depends on the ground: trees, rocks and the river band differ per
 * region. A saved formation is therefore re-checked against the arena at battle time: squads that no longer
 * fit are re-placed, troops that were not in any squad join one, and a battle never fails for a formation.
 *
 * - `autoFormationV5`: melee in front, cavalry on the flanks, archers behind, healers behind them, catapults at
 *   the rear. Every soldier is deployed, squads are split by the unit's squad maximum, and the result is
 *   always legal for `placementProblemV5`.
 * - A V5 template is `{unit, share, x, y}`: `share` is the part of the roster of that unit that goes into the
 *   squad, so it works with any garrison or army size.
 */
import { z } from 'zod';
import { ARENA_TERRAIN } from '../config/arena.ts';
import { ALL_SIM_UNITS, type SimPieceKind, type SimTerrain, type SimUnit } from '../config/battleSim.ts';
import { BATTLE_SIM_V5 } from '../config/battleSimV5.ts';
import { AUTO_V5_DEPTH, FORMATION, FORMATION_V5, squadMaxFor } from '../config/formation.ts';
import type { TerrainId } from '../config/terrain.ts';
import type { SimSideId } from '../battle/types.ts';
import { buildArenaV5, legalDeployCell, mayOverlapPiece, placementProblemV5 } from '../battle/v5/arena.ts';
import type { SimV5Arena, SimV5Side } from '../battle/v5/types.ts';
import type { SimCounts } from '../training/training.ts';
import {
  CreateTemplateCommand,
  LinkTemplateCommand,
  SetAttackFormationCommand,
  SetFormationCommand,
  UpdateTemplateCommand,
  fairSplit,
  type FormationError,
  type FormationKind,
} from './formation.ts';

export interface FormationCellV5 {
  readonly unit: SimUnit;
  readonly size: number;
  /** Squad centre, fine cells. */
  readonly x: number;
  readonly y: number;
}
export interface FortPieceCellV5 {
  readonly piece: SimPieceKind;
  readonly x: number;
  readonly y: number;
}
export interface TemplateCellV5 {
  readonly unit: SimUnit;
  /** Share of the roster's soldiers of this unit that go into this squad (0 < share <= 1). */
  readonly share: number;
  readonly x: number;
  readonly y: number;
}

/** True for a V5 cell (it has `x`/`y`), false for a V4 one (`col`/`row`). */
export const isCellV5 = (c: object): c is FormationCellV5 | TemplateCellV5 | FortPieceCellV5 =>
  'x' in c && 'y' in c;

const K = BATTLE_SIM_V5.spacing;
const cheb = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// ------------------------------------------------------------------------------------------- arena

const arenaMemo = new Map<string, SimV5Arena>();
const ARENA_MEMO_MAX = 256;

/** The battlefield for (terrain, key, fort level). Memoised: callers must not change the returned object. */
export function arenaV5For(opts: {
  readonly terrain: SimTerrain;
  readonly key: string;
  readonly fortLevel?: number;
}): SimV5Arena {
  const id = `${opts.terrain}|${opts.key}|${opts.fortLevel ?? ''}`;
  const hit = arenaMemo.get(id);
  if (hit) return hit;
  const arena = buildArenaV5({
    terrain: opts.terrain,
    key: opts.key,
    ...(opts.fortLevel !== undefined && { fortLevel: opts.fortLevel }),
  });
  if (arenaMemo.size >= ARENA_MEMO_MAX) {
    const oldest = arenaMemo.keys().next();
    if (!oldest.done) arenaMemo.delete(oldest.value);
  }
  arenaMemo.set(id, arena);
  return arena;
}

/**
 * The arena a battle in this region of this season is fought on. Same inputs, same geometry, for the whole
 * season (the key is `seasonId:regionId`); the terrain maps the way V4's does (`ARENA_TERRAIN`).
 */
export function arenaForRegion(
  seasonId: string,
  region: { readonly id: string; readonly terrain: TerrainId },
  fortLevel?: number,
): SimV5Arena {
  return arenaV5For({
    terrain: ARENA_TERRAIN[region.terrain] ?? 'plain',
    key: `${seasonId}:${region.id}`,
    ...(fortLevel !== undefined && { fortLevel }),
  });
}

// ------------------------------------------------------------------------------------------- placement

type Spot = { readonly x: number; readonly y: number };

/** Whether a squad of `unit` may be centred at (x, y) next to the squads and pieces already placed. */
export function squadFitsAt(
  arena: SimV5Arena,
  side: SimSideId,
  placed: readonly Spot[],
  pieces: readonly FortPieceCellV5[],
  unit: SimUnit,
  x: number,
  y: number,
): boolean {
  if (!legalDeployCell(arena, side, x, y)) return false;
  for (const o of placed) if (cheb(x, y, o.x, o.y) < K) return false;
  for (const p of pieces) if (cheb(x, y, p.x, p.y) < K && !mayOverlapPiece(unit, p.piece)) return false;
  return true;
}

/** The legal free cell nearest to a target point, or null when the band is full. Deterministic. */
function nearestFreeCell(
  arena: SimV5Arena,
  side: SimSideId,
  placed: readonly Spot[],
  pieces: readonly FortPieceCellV5[],
  unit: SimUnit,
  tx: number,
  ty: number,
): Spot | null {
  const z = arena.zones[side];
  let best: Spot | null = null;
  let bestCost = Infinity;
  for (let y = z.y0; y <= z.y1; y++)
    for (let x = 0; x < arena.width; x++) {
      const cost = (x - tx) ** 2 + 1.4 * (y - ty) ** 2;
      if (cost >= bestCost) continue;
      if (squadFitsAt(arena, side, placed, pieces, unit, x, y)) {
        best = { x, y };
        bestCost = cost;
      }
    }
  return best;
}

const MELEE_ORDER: readonly SimUnit[] = ['swordsman', 'spearman', 'levy'];
/** Placement priority, front to back. */
const ROLE_ORDER: readonly SimUnit[] = [...MELEE_ORDER, 'cavalry', 'archer', 'healer', 'catapult'];

/** 0..n-1 sorted from the middle outwards (the strongest squads take the centre of a line). */
const centreOut = (n: number): number[] =>
  Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2) || a - b,
  );

const lateralX = (arena: SimV5Arena, i: number, n: number): number =>
  Math.round(2 + (arena.width - 5) * ((i + 0.5) / Math.max(1, n)));

/** Row of a depth (0 = front line, 1 = rear) in a side's band; `frontShift` rows are kept free in front. */
function depthRow(arena: SimV5Arena, side: SimSideId, depth: number, frontShift = 0): number {
  const z = arena.zones[side];
  const front = side === 'attacker' ? z.y0 + 1 + frontShift : z.y1 - 1 - frontShift;
  const rear = side === 'attacker' ? z.y1 - 1 : z.y0 + 1;
  return Math.round(front + (rear - front) * depth);
}

interface PlannedSquad {
  readonly unit: SimUnit;
  readonly size: number;
}

/** Splits a roster into squads (unit squad maximum), merging squads of the biggest stack until `limit` fit. */
function planSquads(roster: SimCounts, limit: number): PlannedSquad[] {
  const counts = new Map<SimUnit, number>();
  const per = new Map<SimUnit, number>();
  for (const u of ALL_SIM_UNITS) {
    const n = Math.floor(roster[u] ?? 0);
    if (n <= 0) continue;
    counts.set(u, n);
    per.set(u, Math.ceil(n / squadMaxFor(u)));
  }
  const total = () => [...per.values()].reduce((s, n) => s + n, 0);
  while (total() > limit) {
    let pick: SimUnit | null = null;
    for (const [u, n] of per) if (n > 1 && (pick === null || n > (per.get(pick) ?? 0))) pick = u;
    if (!pick) break;
    per.set(pick, (per.get(pick) ?? 1) - 1);
  }
  const out: PlannedSquad[] = [];
  for (const u of ROLE_ORDER) {
    const n = per.get(u);
    const count = counts.get(u);
    if (!n || !count) continue;
    const sizes = fairSplit(
      count,
      Array.from({ length: n }, () => 1 / n),
    );
    for (const size of sizes) if (size > 0) out.push({ unit: u, size });
  }
  return out;
}

/** The point a squad would like to stand at: its role's depth, spread along the line. */
function targetsFor(
  arena: SimV5Arena,
  side: SimSideId,
  plan: readonly PlannedSquad[],
  pieces: readonly FortPieceCellV5[],
): Spot[] {
  const frontShift = pieces.some((p) => p.piece === 'wall') ? K + 1 : 0;
  const out: Spot[] = plan.map(() => ({ x: Math.floor(arena.width / 2), y: depthRow(arena, side, 0) }));
  const meleeIdx: number[] = [];
  for (const u of MELEE_ORDER)
    plan.forEach((s, i) => {
      if (s.unit === u) meleeIdx.push(i);
    });
  const slots = centreOut(meleeIdx.length);
  meleeIdx.forEach((i, k) => {
    out[i] = {
      x: lateralX(arena, slots[k] ?? k, meleeIdx.length),
      y: depthRow(arena, side, AUTO_V5_DEPTH.levy, frontShift),
    };
  });
  const cavIdx = plan.map((s, i) => (s.unit === 'cavalry' ? i : -1)).filter((i) => i >= 0);
  cavIdx.forEach((i, k) => {
    const step = K * Math.floor(k / 2);
    out[i] = {
      x: k % 2 === 0 ? 3 + step : arena.width - 4 - step,
      y: depthRow(arena, side, AUTO_V5_DEPTH.cavalry, frontShift),
    };
  });
  const towers = pieces.filter((p) => p.piece === 'tower');
  for (const u of ['archer', 'healer', 'catapult'] as const) {
    const idx = plan.map((s, i) => (s.unit === u ? i : -1)).filter((i) => i >= 0);
    const order = centreOut(idx.length);
    idx.forEach((i, k) => {
      const tower = u === 'archer' ? towers[k] : undefined;
      out[i] = tower
        ? { x: tower.x, y: tower.y }
        : {
            x: lateralX(arena, order[k] ?? k, idx.length),
            y: depthRow(arena, side, AUTO_V5_DEPTH[u], frontShift),
          };
    });
  }
  return out;
}

/** Places a plan (in `ROLE_ORDER`, as `planSquads` returns it); null when some squad finds no cell. */
function placePlan(
  arena: SimV5Arena,
  side: SimSideId,
  plan: readonly PlannedSquad[],
  pieces: readonly FortPieceCellV5[],
  guard: number,
): FormationCellV5[] | null {
  const targets = targetsFor(arena, side, plan, pieces);
  const out: FormationCellV5[] = [];
  for (let i = 0; i < plan.length; i++) {
    const s = plan[i] as PlannedSquad;
    const t = targets[i] as Spot;
    const cell = nearestFreeCell(arena, side, out, pieces, s.unit, t.x, t.y);
    if (!cell) return null;
    out.push({ unit: s.unit, size: s.size, x: cell.x, y: cell.y });
  }
  if (guard > 0) {
    const cell = nearestFreeCell(
      arena,
      side,
      out,
      pieces,
      'levy',
      Math.floor(arena.width / 2),
      depthRow(arena, side, 0.1),
    );
    if (!cell) return null;
    out.push({ unit: 'levy', size: guard, x: cell.x, y: cell.y });
  }
  return out;
}

export interface DeployOptionsV5 {
  /** The defender's fort pieces (ignored for an attacker). */
  readonly fortPieces?: readonly FortPieceCellV5[];
  /** Free home-guard levy (GDD §8): one extra levy squad of exactly this size, always the LAST squad. */
  readonly homeGuard?: number;
}

/**
 * The built-in V5 deployment for a roster: melee front, cavalry on the flanks, archers behind, healers behind
 * them, catapults at the rear. Every soldier is deployed; the home guard (if any) is the last squad. Always
 * legal for `placementProblemV5`.
 */
export function autoFormationV5(
  arena: SimV5Arena,
  side: SimSideId,
  roster: SimCounts,
  kind: FormationKind = side === 'defender' ? 'defence' : 'attack',
  opts: DeployOptionsV5 = {},
): FormationCellV5[] {
  const pieces = kind === 'attack' || side === 'attacker' ? [] : (opts.fortPieces ?? []);
  const guard = Math.max(0, Math.floor(opts.homeGuard ?? 0));
  const kinds = ALL_SIM_UNITS.filter((u) => (roster[u] ?? 0) > 0).length;
  let limit = arena.squadCap - (guard > 0 ? 1 : 0);
  let previous = Infinity;
  for (;;) {
    const plan = planSquads(roster, limit);
    if (plan.length === 0 && guard === 0) return [];
    const placed = placePlan(arena, side, plan, pieces, guard);
    if (placed) return placed;
    if (plan.length >= previous || plan.length <= Math.max(1, kinds))
      throw new Error('No legal V5 deployment for this roster');
    previous = plan.length;
    limit = plan.length - 1;
  }
}

// ------------------------------------------------------------------------------------------- fitting

/** Soldiers in the cells, per unit. */
export function formationCountsV5(cells: readonly { unit: SimUnit; size: number }[]): SimCounts {
  const out: SimCounts = {};
  for (const c of cells) out[c.unit] = (out[c.unit] ?? 0) + c.size;
  return out;
}

/** The saved squads against the soldiers that stand there now: each unit over its count shrinks from the last squad. */
export function fitToRosterV5(cells: readonly FormationCellV5[], roster: SimCounts): FormationCellV5[] {
  const sizes = cells.map((c) => c.size);
  const counts = formationCountsV5(cells);
  for (const u of ALL_SIM_UNITS) {
    let over = (counts[u] ?? 0) - (roster[u] ?? 0);
    if (over <= 0) continue;
    for (let i = cells.length - 1; i >= 0 && over > 0; i--) {
      if ((cells[i] as FormationCellV5).unit !== u) continue;
      const cut = Math.min(over, sizes[i] ?? 0);
      sizes[i] = (sizes[i] ?? 0) - cut;
      over -= cut;
    }
  }
  return cells.map((c, i) => ({ ...c, size: sizes[i] ?? 0 })).filter((c) => c.size > 0);
}

/**
 * The V5 starting line from the saved squads and the complete roster. Saved positions that are still legal on
 * this arena stay; squads that no longer fit (the roster shrank, the ground differs, a piece moved) lose their
 * place; soldiers that are in no squad join a squad of their unit or form new squads at the unit's usual
 * place. When that cannot be done legally the built-in deployment is used, so the result is always legal and
 * holds every soldier (plus the home guard as the last squad).
 */
export function deployFormationV5(
  arena: SimV5Arena,
  side: SimSideId,
  saved: readonly FormationCellV5[],
  roster: SimCounts,
  opts: DeployOptionsV5 = {},
): FormationCellV5[] {
  const pieces = side === 'attacker' ? [] : (opts.fortPieces ?? []);
  const guard = Math.max(0, Math.floor(opts.homeGuard ?? 0));
  const cap = arena.squadCap - (guard > 0 ? 1 : 0);
  const fallback = () =>
    autoFormationV5(arena, side, roster, side === 'defender' ? 'defence' : 'attack', opts);

  const kept: FormationCellV5[] = [];
  for (const c of fitToRosterV5(saved, roster)) {
    if (kept.length >= cap) break;
    if (!ALL_SIM_UNITS.includes(c.unit)) continue;
    if (squadFitsAt(arena, side, kept, pieces, c.unit, c.x, c.y)) kept.push({ ...c });
  }
  const left = { ...roster } as Record<SimUnit, number>;
  for (const [u, n] of Object.entries(formationCountsV5(kept)) as [SimUnit, number][])
    left[u] = (left[u] ?? 0) - n;

  for (const unit of ROLE_ORDER) {
    let n = Math.floor(left[unit] ?? 0);
    if (n <= 0) continue;
    const max = squadMaxFor(unit);
    for (let i = 0; n > 0 && i < kept.length; i++) {
      const c = kept[i] as FormationCellV5;
      if (c.unit !== unit || c.size >= max) continue;
      const add = Math.min(n, max - c.size);
      kept[i] = { ...c, size: c.size + add };
      n -= add;
    }
    while (n > 0 && kept.length < cap) {
      const size = Math.min(n, max);
      const t = targetsFor(arena, side, [{ unit, size }], pieces)[0] as Spot;
      const cell = nearestFreeCell(arena, side, kept, pieces, unit, t.x, t.y);
      if (!cell) break;
      kept.push({ unit, size, x: cell.x, y: cell.y });
      n -= size;
    }
    if (n > 0) {
      // No room for another squad: the rest joins the squads of its unit (even above the usual maximum).
      const idx = kept.map((c, i) => (c.unit === unit ? i : -1)).filter((i) => i >= 0);
      if (idx.length === 0) return fallback();
      const extra = fairSplit(
        n,
        idx.map(() => 1 / idx.length),
      );
      idx.forEach((i, k) => {
        const c = kept[i] as FormationCellV5;
        kept[i] = { ...c, size: c.size + (extra[k] ?? 0) };
      });
    }
  }
  if (guard > 0) {
    const cell = nearestFreeCell(
      arena,
      side,
      kept,
      pieces,
      'levy',
      Math.floor(arena.width / 2),
      depthRow(arena, side, 0.1),
    );
    if (!cell) return fallback();
    kept.push({ unit: 'levy', size: guard, x: cell.x, y: cell.y });
  }
  const total = (c: readonly { size: number }[]) => c.reduce((s, q) => s + q.size, 0);
  const want = ALL_SIM_UNITS.reduce((s, u) => s + Math.floor(roster[u] ?? 0), 0) + guard;
  if (total(kept) !== want || placementProblemV5(arena, side, kept, pieces)) return fallback();
  return kept;
}

/** Fort pieces for the defender: the saved ones the fort still allows and the arena accepts keep their cells. */
export function placeFortPiecesV5(
  arena: SimV5Arena,
  saved: readonly FortPieceCellV5[],
  fortLevel: number,
): FortPieceCellV5[] {
  const allowance = BATTLE_SIM_V5.base.fortPieces[Math.max(0, Math.min(3, Math.floor(fortLevel)))] ?? {};
  const out: FortPieceCellV5[] = [];
  const count = (kind: SimPieceKind) => out.filter((p) => p.piece === kind).length;
  const valid = (list: readonly FortPieceCellV5[]) =>
    placementProblemV5(arena, 'defender', [], list) === null;
  for (const p of saved) {
    if (count(p.piece) >= (allowance[p.piece] ?? 0)) continue;
    if (valid([...out, p])) out.push({ piece: p.piece, x: p.x, y: p.y });
  }
  const z = arena.zones.defender;
  const row: Record<SimPieceKind, number> = {
    wall: z.y1 - 1,
    fence: z.y1 - K,
    tower: z.y1 - 2 * K,
  };
  for (const kind of ['wall', 'tower', 'fence'] as const) {
    const want = allowance[kind] ?? 0;
    const have = count(kind);
    for (let i = 0; i < want - have; i++) {
      const tx = lateralX(arena, centreOut(want)[have + i] ?? i, want);
      let best: FortPieceCellV5 | null = null;
      let bestCost = Infinity;
      for (let y = z.y0; y <= z.y1; y++)
        for (let x = 0; x < arena.width; x++) {
          const cost = (x - tx) ** 2 + (y - row[kind]) ** 2;
          if (cost >= bestCost) continue;
          const cand = { piece: kind, x, y };
          if (valid([...out, cand])) {
            best = cand;
            bestCost = cost;
          }
        }
      if (best) out.push(best);
    }
  }
  return out;
}

/**
 * Fills a template from a roster: each template squad gets its share of its unit's soldiers (fair rounding),
 * then `deployFormationV5` deploys everyone (squads that do not fit the arena move, leftovers join squads).
 */
export function expandTemplateV5(
  arena: SimV5Arena,
  side: SimSideId,
  template: readonly TemplateCellV5[],
  roster: SimCounts,
  opts: DeployOptionsV5 = {},
): FormationCellV5[] {
  const sizes = new Array<number>(template.length).fill(0);
  for (const u of ALL_SIM_UNITS) {
    const idx = template.map((c, i) => (c.unit === u ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    const raw = idx.map((i) => (template[i] as TemplateCellV5).share);
    const sum = raw.reduce((s, r) => s + r, 0) || 1;
    const total = Math.min(1, sum);
    const parts = fairSplit(
      Math.floor(roster[u] ?? 0),
      raw.map((r) => (r / sum) * total),
    );
    idx.forEach((i, k) => (sizes[i] = parts[k] ?? 0));
  }
  const cells: FormationCellV5[] = [];
  template.forEach((c, i) => {
    const size = sizes[i] ?? 0;
    if (size > 0) cells.push({ unit: c.unit, size, x: c.x, y: c.y });
  });
  return deployFormationV5(arena, side, cells, roster, opts);
}

/** A formation as a template: each squad is its share of the roster's soldiers of that unit. */
export function templateFromFormationV5(
  cells: readonly FormationCellV5[],
  roster: SimCounts,
): TemplateCellV5[] {
  const totals = formationCountsV5(cells);
  return cells.map((c) => {
    const of = Math.max(roster[c.unit] ?? 0, totals[c.unit] ?? 0, 1);
    return { unit: c.unit, share: Math.min(1, c.size / of), x: c.x, y: c.y };
  });
}

/** The sim's input for a V5 formation (orders are `auto`). */
export function formationToSimSideV5(
  cells: readonly FormationCellV5[],
  fortPieces: readonly FortPieceCellV5[] = [],
): SimV5Side {
  const squads = cells
    .filter((c) => c.size >= 1)
    .map((c) => ({ unit: c.unit, size: c.size, order: 'auto' as const, x: c.x, y: c.y }));
  return fortPieces.length ? { squads, fortPieces: fortPieces.map((p) => ({ ...p })) } : { squads };
}

// ------------------------------------------------------------------------------------------- validation

export interface ValidateInputV5 {
  readonly arena: SimV5Arena;
  readonly kind: FormationKind;
  readonly cells: readonly FormationCellV5[];
  readonly fortPieces?: readonly FortPieceCellV5[];
  /** The garrison (defence) or the army (attack). */
  readonly available: SimCounts;
}

/** Checks a V5 formation a player wants to save. Returns the problem, or null when fine. */
export function validateFormationV5(f: ValidateInputV5): FormationError | null {
  const side: SimSideId = f.kind === 'attack' ? 'attacker' : 'defender';
  const pieces = f.fortPieces ?? [];
  if (f.cells.length > Math.min(f.arena.squadCap, FORMATION_V5.maxSquads)) return 'formation_too_many_squads';
  for (const c of f.cells) {
    if (!ALL_SIM_UNITS.includes(c.unit)) return 'formation_bad_cell';
    if (!Number.isSafeInteger(c.size) || c.size < 1) return 'formation_bad_size';
  }
  if (f.kind === 'attack' && f.cells.length === 0) return 'formation_empty';
  const used = formationCountsV5(f.cells);
  for (const u of ALL_SIM_UNITS)
    if ((used[u] ?? 0) > (f.available[u] ?? 0)) return 'formation_not_enough_troops';
  if (pieces.length && f.kind === 'attack') return 'formation_bad_piece';
  const problem = placementProblemV5(f.arena, side, f.cells, pieces);
  if (!problem) return null;
  switch (problem.code) {
    case 'too_many':
      return 'formation_too_many_squads';
    case 'wall':
    case 'tower':
      return 'formation_bad_placement';
    case 'out_of_zone':
    case 'blocked':
    case 'overlap':
      return 'formation_bad_cell';
    default:
      return 'formation_bad_piece';
  }
}

const bandOf = (kind: FormationKind): { y0: number; y1: number } => {
  const a = BATTLE_SIM_V5.arena;
  return kind === 'attack'
    ? { y0: a.height - a.zoneDepth, y1: a.height - 1 }
    : { y0: 0, y1: a.zoneDepth - 1 };
};

/**
 * Checks a V5 template's cells: up to the squad maximum, distinct cells inside the side's band, shares per
 * unit summing to at most 1. Terrain is not checked (a template serves every region; the fit moves squads).
 */
export function validateTemplateV5(
  cells: readonly TemplateCellV5[],
  kind: FormationKind = 'defence',
): 'formation_bad_cell' | null {
  if (cells.length > FORMATION_V5.maxSquads) return 'formation_bad_cell';
  const band = bandOf(kind);
  const taken: Spot[] = [];
  const sum: SimCounts = {};
  for (const c of cells) {
    if (!ALL_SIM_UNITS.includes(c.unit)) return 'formation_bad_cell';
    if (!Number.isInteger(c.x) || !Number.isInteger(c.y)) return 'formation_bad_cell';
    if (c.x < 0 || c.x >= BATTLE_SIM_V5.arena.width || c.y < band.y0 || c.y > band.y1)
      return 'formation_bad_cell';
    if (!(c.share > 0 && c.share <= 1)) return 'formation_bad_cell';
    if (taken.some((o) => cheb(c.x, c.y, o.x, o.y) < K)) return 'formation_bad_cell';
    taken.push(c);
    sum[c.unit] = (sum[c.unit] ?? 0) + c.share;
  }
  for (const u of ALL_SIM_UNITS) if ((sum[u] ?? 0) > 1 + 1e-6) return 'formation_bad_cell';
  return null;
}

// ------------------------------------------------------------------------------------------- commands

const X = z
  .number()
  .int()
  .min(0)
  .max(BATTLE_SIM_V5.arena.width - 1);
const Y = z
  .number()
  .int()
  .min(0)
  .max(BATTLE_SIM_V5.arena.height - 1);

export const FormationCellV5Schema = z.strictObject({
  unit: z.enum(ALL_SIM_UNITS),
  size: z.number().int().min(1),
  x: X,
  y: Y,
});
export const FortPieceV5Schema = z.strictObject({
  piece: z.enum(['fence', 'wall', 'tower']),
  x: X,
  y: Y,
});
export const TemplateCellV5Schema = z.strictObject({
  unit: z.enum(ALL_SIM_UNITS),
  share: z.number().gt(0).max(1),
  x: X,
  y: Y,
});

/** Set a region's defence formation by hand in a Combat V5 season. */
export const SetFormationCommandV5 = z.strictObject({
  cells: z.array(FormationCellV5Schema).max(FORMATION_V5.maxSquads),
  fortPieces: z.array(FortPieceV5Schema).max(FORMATION_V5.maxPieces).default([]),
});
export type SetFormationCommandV5 = z.infer<typeof SetFormationCommandV5>;

/** Set a marching army's attack formation in a Combat V5 season. */
export const SetAttackFormationCommandV5 = z.strictObject({
  cells: z.array(FormationCellV5Schema).min(1).max(FORMATION_V5.maxSquads),
});
export type SetAttackFormationCommandV5 = z.infer<typeof SetAttackFormationCommandV5>;

const TemplateName = z.string().trim().min(1).max(FORMATION.templateNameMax);

export const CreateTemplateCommandV5 = z.strictObject({
  name: TemplateName,
  kind: z.enum(['defence', 'attack']).default('defence'),
  isDefault: z.boolean().default(false),
  cells: z.array(TemplateCellV5Schema).max(FORMATION_V5.maxSquads),
});
export type CreateTemplateCommandV5 = z.infer<typeof CreateTemplateCommandV5>;

export const UpdateTemplateCommandV5 = z.strictObject({
  name: TemplateName.optional(),
  isDefault: z.boolean().optional(),
  cells: z.array(TemplateCellV5Schema).max(FORMATION_V5.maxSquads).optional(),
});
export type UpdateTemplateCommandV5 = z.infer<typeof UpdateTemplateCommandV5>;

export const LinkTemplateCommandV5 = z.strictObject({
  templateId: z.string().uuid().nullable(),
  fortPieces: z.array(FortPieceV5Schema).max(FORMATION_V5.maxPieces).optional(),
});
export type LinkTemplateCommandV5 = z.infer<typeof LinkTemplateCommandV5>;

// ------------------------------------------------------------------------------------------- views

export interface FormationTemplateViewV5 {
  readonly id: string;
  readonly slot: number;
  readonly name: string;
  readonly kind: FormationKind;
  readonly isDefault: boolean;
  readonly cells: readonly TemplateCellV5[];
  readonly linked: number;
}

/** A region's defence in a Combat V5 season, with the arena it would be fought on. */
export interface RegionFormationViewV5 {
  readonly combat: 'v5';
  readonly regionId: string;
  readonly regionName: string;
  readonly terrain: SimTerrain;
  readonly fortLevel: number;
  readonly barracksLevel: number;
  readonly garrison: SimCounts;
  readonly homeGuard: number;
  /** What would fight now (the home guard is the last squad when there is one). */
  readonly cells: readonly FormationCellV5[];
  readonly fortPieces: readonly FortPieceCellV5[];
  readonly source: 'saved' | 'template' | 'auto';
  readonly templateId: string | null;
  readonly templates: readonly FormationTemplateViewV5[];
  readonly arena: SimV5Arena;
}

/** An army's attack formation in a Combat V5 season, with the arena of the region it marches on. */
export interface ArmyFormationViewV5 {
  readonly combat: 'v5';
  readonly armyId: string;
  readonly units: SimCounts;
  readonly cells: readonly FormationCellV5[];
  readonly arena: SimV5Arena | null;
}

// The routes accept either shape; the service checks it against the season's ruleset.
export const SetFormationCommandAny = z.union([SetFormationCommand, SetFormationCommandV5]);
export const SetAttackFormationCommandAny = z.union([SetAttackFormationCommand, SetAttackFormationCommandV5]);
export const CreateTemplateCommandAny = z.union([CreateTemplateCommand, CreateTemplateCommandV5]);
export const UpdateTemplateCommandAny = z.union([UpdateTemplateCommand, UpdateTemplateCommandV5]);
export const LinkTemplateCommandAny = z.union([LinkTemplateCommand, LinkTemplateCommandV5]);
