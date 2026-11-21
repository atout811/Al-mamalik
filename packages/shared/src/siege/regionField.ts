import { isUnitId } from '../army/training.ts';
import type { UnitCounts } from '../army/march.ts';
import { DEFAULT_DEFENCE_RULE, DEFENCE_RULES } from '../config/garrison.ts';
import {
  FIELD_POSTS,
  FIELD_TERRAIN,
  REGION_FIELD,
  type FieldPositionKind,
  type FieldStance,
} from '../config/regionField.ts';
import type { TerrainId } from '../config/terrain.ts';
import { UNIT_IDS, type UnitId } from '../config/units.ts';
import type { ApproachSide, SimPiece } from './types.ts';

export interface FieldPosition {
  id: keyof typeof FIELD_POSTS;
  kind: FieldPositionKind;
  col: number;
  row: number;
}

export interface RegionFieldOrders {
  readonly stance: FieldStance;
  readonly fallbackLossPct?: number | undefined;
  readonly placements: Readonly<Record<string, UnitCounts>>;
}

export const DEFAULT_REGION_FIELD_ORDERS: RegionFieldOrders = { stance: 'hold', placements: {} };

export function regionField(terrain: TerrainId): FieldPosition[] {
  const posts = FIELD_TERRAIN[terrain];
  const positions: FieldPosition[] = [];
  for (const id of ['north', 'south', 'west', 'east'] as const) {
    const kind = posts[id];
    if (kind) positions.push({ id, kind, ...FIELD_POSTS[id] });
  }
  return [...positions, { id: 'camp', kind: 'camp', ...FIELD_POSTS.camp }];
}

export function roadEntrySide(from: { x: number; y: number }, to: { x: number; y: number }): ApproachSide {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  if (dx === 0 && dy === 0) return 'S';
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
}

export function validateRegionFieldOrders(
  terrain: TerrainId,
  stationed: UnitCounts,
  orders: RegionFieldOrders,
) {
  if (orders.stance === 'ambush' && terrain !== REGION_FIELD.ambushTerrain) return 'field_bad_stance';
  const pct = orders.fallbackLossPct;
  const range = REGION_FIELD.fallbackLossPct;
  if (
    orders.stance === 'delay'
      ? pct === undefined || !Number.isInteger(pct) || pct < range.min || pct > range.max
      : pct !== undefined
  )
    return 'field_bad_threshold';
  const ids = new Set<string>(
    regionField(terrain)
      .filter((p) => p.id !== 'camp')
      .map((p) => p.id),
  );
  const remaining: Partial<Record<UnitId, number>> = { ...stationed };
  for (const [id, units] of Object.entries(orders.placements)) {
    if (!ids.has(id)) return 'field_bad_position';
    for (const [unit, count] of Object.entries(units)) {
      if (!isUnitId(unit) || !Number.isSafeInteger(count) || count < 0) return 'field_bad_unit';
      const left = (remaining[unit] ?? 0) - count;
      if (left < 0) return 'not_enough_units';
      remaining[unit] = left;
    }
  }
  return null;
}

/** The unassigned troops camp at the outpost. Saved assignments shrink as troops leave or are lost. */
export function fieldDeployment(terrain: TerrainId, stationed: UnitCounts, orders: RegionFieldOrders) {
  const remaining: Partial<Record<UnitId, number>> = { ...stationed };
  return regionField(terrain).map((post) => {
    if (post.id === 'camp') return { ...post, units: remaining };
    const units: Partial<Record<UnitId, number>> = {};
    for (const unit of UNIT_IDS) {
      const count = Math.min(remaining[unit] ?? 0, orders.placements[post.id]?.[unit] ?? 0);
      if (count <= 0) continue;
      units[unit] = count;
      remaining[unit] = (remaining[unit] ?? 0) - count;
    }
    return { ...post, units };
  });
}

/** A compact fort around the camp, with the gate facing the terrain's primary approach. */
export function fieldFort(terrain: TerrainId, level: number): SimPiece[] {
  const { firstLevel, moatLevel, stoneLevel } = REGION_FIELD.fort;
  if (level < firstLevel) return [];
  const { col, row } = FIELD_POSTS.camp;
  const gateRow = terrain === 'mountain' ? row - 2 : row + 3;
  const stone = level >= stoneLevel || terrain === 'mountain';
  const pieces: SimPiece[] = [];
  for (let r = row - 2; r <= row + 3; r++) {
    for (let c = col - 2; c <= col + 3; c++) {
      const westOrEast = c === col - 2 || c === col + 3;
      const northOrSouth = r === row - 2 || r === row + 3;
      if (!westOrEast && !northOrSouth) continue;
      const kind =
        c === col && r === gateRow
          ? 'gate'
          : level >= moatLevel && westOrEast && northOrSouth
            ? 'tower'
            : stone
              ? 'wall_stone'
              : 'wall_wood';
      pieces.push({ kind, col: c, row: r });
      if (level >= moatLevel && northOrSouth && c !== col)
        pieces.push({ kind: 'moat', col: c, row: r + Math.sign(r - row) });
    }
  }
  return pieces;
}

export function fieldBattleDefence(
  terrain: TerrainId,
  fortLevel: number,
  stationed: UnitCounts,
  orders = DEFAULT_REGION_FIELD_ORDERS,
) {
  return {
    layout: fieldFort(terrain, fortLevel),
    garrison: {
      wall: {},
      gate: {},
      reserve: {},
      rule: DEFAULT_DEFENCE_RULE,
      params: DEFENCE_RULES[DEFAULT_DEFENCE_RULE].params,
    },
    field: {
      posts: fieldDeployment(terrain, stationed, orders),
      stance: orders.stance,
      fallbackLossPct: orders.fallbackLossPct,
    },
  };
}
