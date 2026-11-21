/**
 * DefenceGarrison: how the troops stationed in the capital are split into wall / gate / reserve, plus the chosen
 * defence rule. Pure functions. `resolveGarrison` is what battle sim v2 consumes.
 */
import type { UnitCounts } from '../army/march.ts';
import { isUnitId } from '../army/training.ts';
import {
  DEFAULT_DEFENCE_RULE,
  DEFENCE_RULE_IDS,
  DEFENCE_RULES,
  GARRISON_CAPACITY,
  type DefenceRuleId,
  type DefenceRuleParams,
} from '../config/garrison.ts';
import type { UnitId } from '../config/units.ts';
import { BATTLE_PLAN } from '../config/siege.ts';
import type { FortPiece } from '../fortify/fortify.ts';

/** What the player saves. The reserve is not stored: it is whatever stands in the capital and is not assigned. */
export interface GarrisonOrders {
  readonly wall: UnitCounts;
  readonly gate: UnitCounts;
  readonly rule: DefenceRuleId;
  /** Wall or tower cells the player placed the wall troops on. Empty = spread over the whole wall. */
  readonly posts?: readonly PostCell[];
  /** Where the reserve waits inside the walls. Unset = the middle of the castle. */
  readonly reserveAt?: PostCell;
}

export interface PostCell {
  readonly col: number;
  readonly row: number;
}

/** The full split the battle sim reads. wall + gate + reserve always equals the stationed troops. */
export interface DefenceGarrison {
  readonly wall: UnitCounts;
  readonly gate: UnitCounts;
  readonly reserve: UnitCounts;
  readonly rule: DefenceRuleId;
  readonly params: DefenceRuleParams;
  readonly posts?: readonly PostCell[];
  readonly reserveAt?: PostCell;
}

export type GarrisonError =
  | 'garrison_bad_rule'
  | 'garrison_bad_unit'
  | 'garrison_not_enough_units'
  | 'garrison_wall_full'
  | 'garrison_gate_full'
  | 'garrison_bad_post';

export const EMPTY_GARRISON_ORDERS: GarrisonOrders = { wall: {}, gate: {}, rule: DEFAULT_DEFENCE_RULE };

export const isDefenceRule = (s: string): s is DefenceRuleId =>
  (DEFENCE_RULE_IDS as readonly string[]).includes(s);

export const unitsTotal = (u: UnitCounts): number => Object.values(u).reduce((s, n) => s + (n ?? 0), 0);

/** Keeps only valid placement: posts must be built wall or tower cells (no repeats), the reserve a free cell of the grid. Null = invalid. */
export function cleanPlacement(
  posts: readonly PostCell[] | undefined,
  reserveAt: PostCell | null | undefined,
  pieces: readonly Partial<FortPiece>[],
): { posts?: PostCell[]; reserveAt?: PostCell } | null {
  const out: { posts?: PostCell[]; reserveAt?: PostCell } = {};
  const at = (c: PostCell) => pieces.find((p) => p.col === c.col && p.row === c.row);
  const inGrid = (c: PostCell) =>
    Number.isInteger(c.col) &&
    Number.isInteger(c.row) &&
    c.col >= 0 &&
    c.row >= 0 &&
    c.col < 20 &&
    c.row < 20;
  if (posts && posts.length > 0) {
    if (posts.length > BATTLE_PLAN.maxPosts) return null;
    const seen = new Set<string>();
    const list: PostCell[] = [];
    for (const c of posts) {
      const piece = inGrid(c) ? at(c) : undefined;
      if (!piece || (piece.kind !== 'wall_wood' && piece.kind !== 'wall_stone' && piece.kind !== 'tower'))
        return null;
      const key = c.col + ',' + c.row;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ col: c.col, row: c.row });
    }
    out.posts = list;
  }
  if (reserveAt) {
    if (!inGrid(reserveAt) || at(reserveAt)) return null;
    out.reserveAt = { col: reserveAt.col, row: reserveAt.row };
  }
  return out;
}

/** Room for troops on the wall and at the gate, from the built pieces. */
export function garrisonCapacity(pieces: readonly Pick<FortPiece, 'kind'>[]): { wall: number; gate: number } {
  let wall = 0;
  let gate = 0;
  for (const p of pieces) {
    if (p.kind === 'wall_wood' || p.kind === 'wall_stone') wall += GARRISON_CAPACITY.perWall;
    else if (p.kind === 'tower') wall += GARRISON_CAPACITY.perTower;
    else if (p.kind === 'gate') gate += GARRISON_CAPACITY.perGate;
  }
  return { wall, gate };
}

export type GarrisonCheck = { ok: true; orders: GarrisonOrders } | { ok: false; error: GarrisonError };

/** Validates a player's orders against the stationed troops and the built pieces. Zero counts are dropped. */
export function validateGarrison(input: {
  wall: Readonly<Record<string, number>>;
  gate: Readonly<Record<string, number>>;
  rule: string;
  stationed: UnitCounts;
  pieces: readonly Pick<FortPiece, 'kind'>[] | readonly FortPiece[];
  posts?: readonly PostCell[] | undefined;
  reserveAt?: PostCell | null | undefined;
}): GarrisonCheck {
  if (!isDefenceRule(input.rule)) return { ok: false, error: 'garrison_bad_rule' };
  const clean = (raw: Readonly<Record<string, number>>): UnitCounts | null => {
    const out: Partial<Record<UnitId, number>> = {};
    for (const [id, n] of Object.entries(raw)) {
      if (!isUnitId(id) || !Number.isInteger(n) || n < 0) return null;
      if (n > 0) out[id] = n;
    }
    return out;
  };
  const wall = clean(input.wall);
  const gate = clean(input.gate);
  if (!wall || !gate) return { ok: false, error: 'garrison_bad_unit' };
  const ids = new Set<UnitId>([...(Object.keys(wall) as UnitId[]), ...(Object.keys(gate) as UnitId[])]);
  for (const id of ids) {
    if ((wall[id] ?? 0) + (gate[id] ?? 0) > (input.stationed[id] ?? 0)) {
      return { ok: false, error: 'garrison_not_enough_units' };
    }
  }
  const cap = garrisonCapacity(input.pieces);
  if (unitsTotal(wall) > cap.wall) return { ok: false, error: 'garrison_wall_full' };
  if (unitsTotal(gate) > cap.gate) return { ok: false, error: 'garrison_gate_full' };
  const placed = cleanPlacement(input.posts, input.reserveAt, input.pieces as readonly Partial<FortPiece>[]);
  if (!placed) return { ok: false, error: 'garrison_bad_post' };
  return { ok: true, orders: { wall, gate, rule: input.rule, ...placed } };
}

/**
 * Turns saved orders + the troops that are really in the capital now into the split the sim reads.
 * Orders are clamped (units trained away or killed since saving shrink the groups: wall first, then gate),
 * and the rest stands in the reserve. Deterministic: units are visited in sorted-id order.
 */
export function resolveGarrison(stationed: UnitCounts, orders: GarrisonOrders): DefenceGarrison {
  const wall: Partial<Record<UnitId, number>> = {};
  const gate: Partial<Record<UnitId, number>> = {};
  const reserve: Partial<Record<UnitId, number>> = {};
  for (const id of (Object.keys(stationed) as UnitId[]).sort()) {
    let left = stationed[id] ?? 0;
    const w = Math.min(left, orders.wall[id] ?? 0);
    left -= w;
    const g = Math.min(left, orders.gate[id] ?? 0);
    left -= g;
    if (w > 0) wall[id] = w;
    if (g > 0) gate[id] = g;
    if (left > 0) reserve[id] = left;
  }
  return {
    wall,
    gate,
    reserve,
    rule: orders.rule,
    params: DEFENCE_RULES[orders.rule].params,
    ...(orders.posts?.length ? { posts: orders.posts } : {}),
    ...(orders.reserveAt ? { reserveAt: orders.reserveAt } : {}),
  };
}

/** Absent commanders can leave standing orders to staff unused wall and gate posts. */
export function staffCapitalPosts(
  garrison: DefenceGarrison,
  pieces: readonly Pick<FortPiece, 'kind'>[],
): DefenceGarrison {
  const cap = garrisonCapacity(pieces);
  const wall = { ...garrison.wall };
  const gate = { ...garrison.gate };
  const reserve = { ...garrison.reserve };
  const archers = Math.min(reserve.archer ?? 0, Math.max(0, cap.wall - unitsTotal(wall)));
  const spearmen = Math.min(reserve.spearman ?? 0, Math.max(0, cap.gate - unitsTotal(gate)));
  if (archers) {
    wall.archer = (wall.archer ?? 0) + archers;
    reserve.archer = (reserve.archer ?? 0) - archers;
    if (!reserve.archer) delete reserve.archer;
  }
  if (spearmen) {
    gate.spearman = (gate.spearman ?? 0) + spearmen;
    reserve.spearman = (reserve.spearman ?? 0) - spearmen;
    if (!reserve.spearman) delete reserve.spearman;
  }
  return { ...garrison, wall, gate, reserve };
}
