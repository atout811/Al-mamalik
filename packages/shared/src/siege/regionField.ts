import type { UnitCounts } from '../army/march.ts';
import { DEFAULT_DEFENCE_RULE, DEFENCE_RULES } from '../config/garrison.ts';
import {
  FIELD_POSTS,
  FIELD_TERRAIN,
  positionEffect,
  REGION_DEFENCE,
  type FieldPositionKind,
  type FieldStance,
} from '../config/regionField.ts';
import type { TerrainId } from '../config/terrain.ts';
import { UNIT_IDS, type UnitId } from '../config/units.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import type { ApproachSide, SimPiece } from './types.ts';

export interface FieldPosition {
  id: keyof typeof FIELD_POSTS;
  kind: FieldPositionKind;
  col: number;
  row: number;
}

export interface RegionFieldOrders {
  readonly stance: FieldStance;
}

export const DEFAULT_REGION_FIELD_ORDERS: RegionFieldOrders = { stance: 'hold' };
const CAMP = { id: 'camp', kind: 'camp', ...FIELD_POSTS.camp } as const;

export function regionField(terrain: TerrainId): FieldPosition[] {
  const posts = FIELD_TERRAIN[terrain];
  const positions: FieldPosition[] = [];
  for (const id of ['north', 'south', 'west', 'east'] as const) {
    const kind = posts[id];
    if (kind) positions.push({ id, kind, ...FIELD_POSTS[id] });
  }
  return [...positions, { ...CAMP }];
}

export function roadEntrySide(from: { x: number; y: number }, to: { x: number; y: number }): ApproachSide {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  if (dx === 0 && dy === 0) return 'S';
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
}

export function validateRegionFieldOrders(terrain: TerrainId, orders: RegionFieldOrders) {
  return orders.stance === 'ambush' && !REGION_DEFENCE.ambushTerrains.includes(terrain)
    ? 'field_bad_stance'
    : null;
}

/** Apply inactivity at the time of the fight, leaving the player's saved stance intact. */
export function fieldStanceAt(
  terrain: TerrainId,
  orders: RegionFieldOrders | null,
  lastActive: number,
  at: number,
) {
  if (at - lastActive >= REGION_DEFENCE.inactiveHours * MS_PER_HOUR) return 'delay';
  return orders && !validateRegionFieldOrders(terrain, orders)
    ? orders.stance
    : DEFAULT_REGION_FIELD_ORDERS.stance;
}

/** Auto picks the largest damage bonus, then range. Ties follow the terrain's post order. */
export function fieldDeployment(
  terrain: TerrainId,
  stationed: UnitCounts,
  mode: 'auto' | { readonly placements: Readonly<Record<string, UnitCounts>> } = 'auto',
) {
  const positions = regionField(terrain);
  if (mode === 'auto') {
    const camp = { ...CAMP, units: {} as Partial<Record<UnitId, number>> };
    const posts = positions
      .filter((p) => p.id !== 'camp')
      .map((post) => ({ ...post, units: {} as Partial<Record<UnitId, number>> }));
    for (const unit of UNIT_IDS) {
      const count = stationed[unit] ?? 0;
      if (count <= 0) continue;
      let best: (typeof posts)[number] = camp;
      let bestDamage = 1000;
      let bestRange = 0;
      for (const post of posts) {
        const effect = positionEffect(post.kind, unit);
        const damage = effect?.damagePermille ?? 1000;
        const range = effect?.range ?? 0;
        if (damage > bestDamage || (damage === bestDamage && range > bestRange)) {
          best = post;
          bestDamage = damage;
          bestRange = range;
        }
      }
      best.units[unit] = count;
    }
    return [...posts, camp];
  }
  const remaining: Partial<Record<UnitId, number>> = { ...stationed };
  return positions.map((post) => {
    if (post.id === 'camp') return { ...post, units: remaining };
    const units: Partial<Record<UnitId, number>> = {};
    for (const unit of UNIT_IDS) {
      const count = Math.min(remaining[unit] ?? 0, mode.placements[post.id]?.[unit] ?? 0);
      if (count <= 0) continue;
      units[unit] = count;
      remaining[unit] = (remaining[unit] ?? 0) - count;
    }
    return { ...post, units };
  });
}

/** A compact fort around the camp, with the gate facing the terrain's primary approach. */
export function fieldFort(terrain: TerrainId, level: number): SimPiece[] {
  const { firstLevel, moatLevel, stoneLevel } = REGION_DEFENCE.fort;
  if (level < firstLevel) return [];
  const { col, row } = FIELD_POSTS.camp;
  const gateRow = terrain === 'mountain' ? row - 2 : row + 3;
  const stone = level >= stoneLevel;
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
  orders?: RegionFieldOrders,
  ambushRevealed = false,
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
      posts: fieldDeployment(terrain, stationed, 'auto'),
      stance: orders?.stance ?? DEFAULT_REGION_FIELD_ORDERS.stance,
      fallbackLossPct: orders?.stance === 'delay' ? REGION_DEFENCE.fallbackLossPct : undefined,
      ...(orders ? { playerStance: true } : {}),
      ...(ambushRevealed ? { ambushRevealed: true } : {}),
    },
  };
}
