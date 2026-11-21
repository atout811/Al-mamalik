/**
 * The plan board's rules, pure: what a drag or a tap on the ground changes, and the still battle picture the
 * scene draws. The scene (`PlanBoardScene`) only turns touches into these calls, so everything here is tested.
 */
import {
  boardFromOrders,
  garrisonCapacity,
  ordersFromDrag,
  DEFENCE_RULE_IDS,
  moveSquad,
  resolveGarrison,
  simulateBattleV2,
  wavesFromMap,
  EMPTY_GARRISON_ORDERS,
  type ApproachSide,
  type AttackDraft,
  type AttackPlanV2,
  type DefenceRuleId,
  type DefenceZone,
  type DragBoard,
  type GarrisonOrders,
  type Lane,
  type PlanCell,
  type ScoutSnapshot,
  type SimPiece,
  type TerrainId,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';
import { MAX_WAVES } from '@mamalik/shared';
import type { ReplayLog } from './presentation.ts';

export const GRID_CELLS = 20;
const MIDDLE = (GRID_CELLS - 1) / 2;
/** A drop this far (in cells) from the middle of the side picks the flank. */
const FLANK_FROM = 3.5;
/** How close (cells) a tap or drop has to land to a wall piece to count as on it. */
export const PIECE_REACH = 1.7;

/** Attack board state. This is the shape `MarchSheet` keeps (`PlannerState` extends it). */
export interface AttackBoard {
  side: ApproachSide;
  /** Wave number of each unit type, 0 = first. */
  waveOf: Partial<Record<UnitId, number>>;
  lanes: Partial<Record<UnitId, Lane>>;
  priority: 'gate' | 'weakest_wall' | 'towers';
  /** Wall, tower or gate the attacker tapped. */
  target?: PlanCell | undefined;
  retreat: number;
}

export const emptyAttackBoard = (): AttackBoard => ({
  side: 'S',
  waveOf: {},
  lanes: {},
  priority: 'gate',
  retreat: 0,
});

/** Board state → the draft `buildAttackPlan` turns into the plan the march command carries. */
export function attackDraft(b: AttackBoard, known: boolean, pieces: readonly SimPiece[]): AttackDraft {
  const waves = wavesFromMap(b.waveOf);
  const base = {
    side: b.side,
    waves,
    ...(Object.keys(b.lanes).length > 0 ? { lanes: b.lanes } : {}),
    ...(b.retreat > 0 ? { retreatLossShare: b.retreat } : {}),
  };
  if (!known) return base;
  const hit = b.target ? pieces.find((p) => p.col === b.target?.col && p.row === b.target.row) : undefined;
  return {
    ...base,
    targetPriority: hit
      ? hit.kind === 'gate'
        ? 'gate'
        : hit.kind === 'tower'
          ? 'towers'
          : 'weakest_wall'
      : b.priority,
    ...(hit ? { siegeTarget: { col: hit.col, row: hit.row } } : {}),
  };
}

/** The other way: a draft (from "خطة تلقائية") → board state. */
export function attackBoardFromDraft(d: AttackDraft): AttackBoard {
  const waveOf: Partial<Record<UnitId, number>> = {};
  (d.waves ?? []).forEach((w, i) => w.forEach((u) => (waveOf[u] = i)));
  return {
    side: d.side ?? 'S',
    waveOf,
    lanes: { ...(d.lanes ?? {}) },
    priority: d.targetPriority ?? 'gate',
    target: d.siegeTarget,
    retreat: d.retreatLossShare ?? 0,
  };
}

/** Which flank a cell is on, seen from the chosen side. */
export function laneOfCell(side: ApproachSide, col: number, row: number): Lane {
  const lateral = (side === 'N' || side === 'S' ? col : row) - MIDDLE;
  return lateral < -FLANK_FROM ? 'left' : lateral > FLANK_FROM ? 'right' : 'centre';
}

/** Tap on a unit's badge: its wave goes 1 → 2 → 3 → … and back to 1, never past the number of waves allowed. */
export function cycleWave(b: AttackBoard, unit: UnitId, unitCount: number): AttackBoard {
  const max = Math.min(MAX_WAVES, Math.max(1, unitCount));
  const next = ((b.waveOf[unit] ?? 0) + 1) % max;
  return { ...b, waveOf: { ...b.waveOf, [unit]: next } };
}

export function dropOnLane(b: AttackBoard, unit: UnitId, lane: Lane): AttackBoard {
  const lanes = Object.fromEntries(
    Object.entries(b.lanes).filter(([u]) => u !== unit),
  ) as AttackBoard['lanes'];
  return { ...b, lanes: lane === 'centre' ? lanes : { ...lanes, [unit]: lane } };
}

/** Nearest standing piece within reach (cells) of a point given in cell units; gates win ties. */
export function pieceNear(
  pieces: readonly { kind: string; col: number; row: number }[],
  col: number,
  row: number,
  kinds?: readonly string[],
  reach = PIECE_REACH,
): { kind: string; col: number; row: number } | undefined {
  let best: { kind: string; col: number; row: number } | undefined;
  let bestD = reach;
  for (const p of pieces) {
    if (kinds && !kinds.includes(p.kind)) continue;
    if (!(p.kind === 'gate' || p.kind === 'tower' || p.kind.startsWith('wall'))) continue;
    const d = Math.hypot(p.col + 0.5 - col, p.row + 0.5 - row) - (p.kind === 'gate' ? 0.3 : 0);
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

export function toggleTarget(b: AttackBoard, cell: PlanCell): AttackBoard {
  const same = b.target?.col === cell.col && b.target.row === cell.row;
  return { ...b, target: same ? undefined : cell };
}

export const RETREAT_STEPS = [0, 0.25, 0.5, 0.75] as const;
export function nextRetreat(share: number): number {
  const i = RETREAT_STEPS.findIndex((s) => s === share);
  return RETREAT_STEPS[(i + 1) % RETREAT_STEPS.length] ?? 0;
}

/* ---------------------------------------------------------------- defender */

export interface DefendBoard {
  board: DragBoard;
  posts: PlanCell[];
  reserveAt?: PlanCell | undefined;
  rule: DefenceRuleId;
}

export function defendBoardFromOrders(stationed: UnitCounts, saved: GarrisonOrders): DefendBoard {
  return {
    board: boardFromOrders(stationed, saved),
    posts: [...(saved.posts ?? [])],
    reserveAt: saved.reserveAt,
    rule: saved.rule,
  };
}

export const defendOrders = (b: DefendBoard): GarrisonOrders => ({
  ...ordersFromDrag(b.board, b.rule),
  ...(b.posts.length ? { posts: b.posts } : {}),
  ...(b.reserveAt ? { reserveAt: b.reserveAt } : {}),
});

export function nextRule(rule: DefenceRuleId): DefenceRuleId {
  const i = DEFENCE_RULE_IDS.indexOf(rule);
  return DEFENCE_RULE_IDS[(i + 1) % DEFENCE_RULE_IDS.length] ?? rule;
}

/** Drop a squad (all troops of one unit type in one zone) at a point of the castle, given in cell units. */
export function dropSquad(
  b: DefendBoard,
  stationed: UnitCounts,
  pieces: readonly SimPiece[],
  unit: UnitId,
  from: DefenceZone,
  col: number,
  row: number,
): DefendBoard {
  if (col < -0.5 || row < -0.5 || col > GRID_CELLS + 0.5 || row > GRID_CELLS + 0.5) return b;
  const cap = garrisonCapacity(pieces);
  const n = from === 'reserve' ? (stationed[unit] ?? 0) : (b.board[from][unit] ?? 0);
  const piece = pieceNear(pieces, col, row);
  if (piece?.kind === 'gate') {
    return { ...b, board: moveSquad(b.board, stationed, cap, unit, from, 'gate', n) };
  }
  if (piece) {
    const posts = b.posts.some((p) => p.col === piece.col && p.row === piece.row)
      ? b.posts
      : [...b.posts, { col: piece.col, row: piece.row }];
    return { ...b, posts, board: moveSquad(b.board, stationed, cap, unit, from, 'wall', n) };
  }
  const cell = {
    col: Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(col))),
    row: Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(row))),
  };
  return { ...b, reserveAt: cell, board: moveSquad(b.board, stationed, cap, unit, from, 'reserve', n) };
}

export function togglePost(b: DefendBoard, piece: PlanCell): DefendBoard {
  const has = b.posts.some((p) => p.col === piece.col && p.row === piece.row);
  return {
    ...b,
    posts: has ? b.posts.filter((p) => !(p.col === piece.col && p.row === piece.row)) : [...b.posts, piece],
  };
}

/* -------------------------------------------------------------- still log */

type Sim = ReturnType<typeof simulateBattleV2>['log'];

/** The battle as a still picture: every squad stands on the cell the plan gives it, nothing moves. */
export function stillLog(log: Sim): ReplayLog {
  return {
    ...log,
    squads: log.squads.map((s) => ({ ...s, spawnTick: 0 })),
    events: [],
    endTick: 0,
    structures: log.structures.map((s) => ({ ...s, hp: s.maxHp, damageTaken: 0, damageDealt: 0 })),
  } as ReplayLog;
}

export function attackStill(input: {
  army: UnitCounts;
  plan: AttackPlanV2;
  pieces: readonly SimPiece[];
  foe: UnitCounts;
  terrain: TerrainId;
}): ReplayLog {
  const garrison = resolveGarrison(input.foe, EMPTY_GARRISON_ORDERS);
  return stillLog(
    simulateBattleV2(input.army, input.plan, input.pieces, garrison, { terrain: input.terrain }, 'board').log,
  );
}

export function defendStill(input: {
  stationed: UnitCounts;
  orders: GarrisonOrders;
  pieces: readonly SimPiece[];
  terrain: TerrainId;
}): ReplayLog {
  const garrison = resolveGarrison(input.stationed, input.orders);
  return stillLog(simulateBattleV2({}, {}, input.pieces, garrison, { terrain: input.terrain }, 'board').log);
}

export function snapshotPieces(s: ScoutSnapshot | null): SimPiece[] {
  return s ? [...s.pieces] : [];
}
