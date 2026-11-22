/**
 * Capital builder 2.0: the commands that change the city's layout. Roads (drawn by dragging, instant, cheap)
 * and moving a building. The server validates with these; the client previews with them.
 */
import { CITY } from '../config/capitalCity.ts';
import { isBuildingId } from '../buildings/plan.ts';
import { RESOURCE_IDS, type ResourceCost, type ResourceId } from '../config/resources.ts';
import { buildCost } from '../buildings/levels.ts';
import {
  checkSpot,
  describePlacement,
  type CityLayout,
  type PlacementError,
  type PlacementReport,
  type Spot,
} from './capitalSite.ts';
import { inGrid, keyOf, rectCells } from './capitalCity.ts';
import { BUILDING_SLOTS } from './capitalGrid.ts';
import { isPlacedType } from './capitalSite.ts';

const scale = (cost: ResourceCost, n: number): ResourceCost => {
  const out: Partial<Record<ResourceId, number>> = {};
  for (const [r, v] of Object.entries(cost) as [ResourceId, number][]) out[r] = v * n;
  return out;
};

// ---------------------------------------------------------------------------------------------- roads

export type RoadError =
  | 'road_empty_edit'
  | 'road_too_many'
  | 'road_limit'
  | 'road_bad_cell'
  | 'road_on_building'
  | 'road_on_wall'
  | 'on_water'
  | 'road_nothing_to_remove';

export type RoadPlan =
  | { readonly ok: true; readonly roads: Spot[]; readonly added: Spot[]; readonly cost: ResourceCost }
  | { readonly ok: false; readonly error: RoadError };

/**
 * Add and remove road tiles. Adding a tile that is already a road costs nothing and is ignored; removing
 * gives nothing back. Roads cannot cross buildings, water or walls.
 */
export function planRoadEdit(input: {
  layout: CityLayout;
  current: readonly Spot[];
  add: readonly Spot[];
  remove: readonly Spot[];
}): RoadPlan {
  const { layout, add, remove } = input;
  if (add.length === 0 && remove.length === 0) return { ok: false, error: 'road_empty_edit' };
  if (add.length > CITY.roads.maxEdit || remove.length > CITY.roads.maxEdit) {
    return { ok: false, error: 'road_too_many' };
  }
  const tiles = new Map(input.current.map((r) => [keyOf(r.col, r.row), { col: r.col, row: r.row }]));
  for (const c of remove) {
    if (!inGrid(c.col, c.row)) return { ok: false, error: 'road_bad_cell' };
    if (!tiles.delete(keyOf(c.col, c.row))) return { ok: false, error: 'road_nothing_to_remove' };
  }
  const built = new Set<string>();
  for (const r of layout.rects.values()) for (const k of rectCells(r)) built.add(k);
  const water = new Set<string>();
  for (const d of layout.deposits) if (d.kind === 'water') for (const k of rectCells(d)) water.add(k);
  const added: Spot[] = [];
  for (const c of add) {
    if (!inGrid(c.col, c.row)) return { ok: false, error: 'road_bad_cell' };
    const k = keyOf(c.col, c.row);
    if (built.has(k)) return { ok: false, error: 'road_on_building' };
    if (layout.walls.has(k)) return { ok: false, error: 'road_on_wall' };
    if (water.has(k)) return { ok: false, error: 'on_water' };
    if (tiles.has(k)) continue;
    tiles.set(k, { col: c.col, row: c.row });
    added.push({ col: c.col, row: c.row });
  }
  if (tiles.size > CITY.roads.maxTiles) return { ok: false, error: 'road_limit' };
  return {
    ok: true,
    roads: [...tiles.values()].sort((a, b) => a.row - b.row || a.col - b.col),
    added,
    cost: scale(CITY.roads.costPerTile, added.length),
  };
}

/** The tiles of a drag from one cell to another, one straight run then one turn (no diagonal gaps). */
export function roadLine(from: Spot, to: Spot): Spot[] {
  const out: Spot[] = [];
  const stepC = Math.sign(to.col - from.col);
  const stepR = Math.sign(to.row - from.row);
  let { col, row } = from;
  out.push({ col, row });
  // The longer leg first, so a short wobble of the finger does not bend the road.
  const horizontalFirst = Math.abs(to.col - from.col) >= Math.abs(to.row - from.row);
  const legs: ('c' | 'r')[] = horizontalFirst ? ['c', 'r'] : ['r', 'c'];
  for (const leg of legs) {
    if (leg === 'c') while (col !== to.col) out.push({ col: (col += stepC), row });
    else while (row !== to.row) out.push({ col, row: (row += stepR) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- moving

export type MoveError = PlacementError | 'move_fixed' | 'not_built' | 'move_busy' | 'move_same_spot';

export type MovePlan =
  | { readonly ok: true; readonly cost: ResourceCost; readonly report: PlacementReport }
  | { readonly ok: false; readonly error: MoveError };

/** Moving a finished building. Instant, costs a little, and follows the same ground rules as building. */
export function planMove(input: {
  type: string;
  to: Spot;
  layout: CityLayout;
  /** Types with a build or upgrade order running or waiting. */
  busyTypes: ReadonlySet<string>;
}): MovePlan {
  const { type, to, layout } = input;
  if (
    (CITY.move.fixed as readonly string[]).includes(type) ||
    (!isPlacedType(type) && !BUILDING_SLOTS[type])
  ) {
    return { ok: false, error: 'move_fixed' };
  }
  if (!layout.builtTypes.has(type)) return { ok: false, error: 'not_built' };
  if (input.busyTypes.has(type)) return { ok: false, error: 'move_busy' };
  const now = layout.rects.get(type);
  if (now && now.col === to.col && now.row === to.row) return { ok: false, error: 'move_same_spot' };
  const check = checkSpot(type, to, layout);
  if (!check.ok) return { ok: false, error: check.error };
  return { ok: true, cost: { ...CITY.move.cost }, report: describePlacement(type, to, layout) };
}

export function planDemolish(input: {
  type: string;
  buildings: readonly { type: string; level: number }[];
  busyTypes: ReadonlySet<string>;
}):
  | { ok: true; refund: ResourceCost }
  | { ok: false; error: 'demolish_castle' | 'demolish_storage' | 'demolish_busy' | 'not_built' } {
  const { type, buildings, busyTypes } = input;
  if (type === 'castle') return { ok: false, error: 'demolish_castle' };
  const building = buildings.find((b) => b.type === type && b.level > 0);
  if (!isBuildingId(type) || !building) return { ok: false, error: 'not_built' };
  // The capital currently has at most one building of each type.
  if ((CITY.demolish.requiredStorage as readonly string[]).includes(type))
    return { ok: false, error: 'demolish_storage' };
  if (busyTypes.has(type)) return { ok: false, error: 'demolish_busy' };
  const costs = Array.from({ length: building.level }, (_, i) => buildCost(type, i + 1));
  const refund: Partial<Record<ResourceId, number>> = {};
  for (const r of RESOURCE_IDS) {
    const paid = costs.reduce((sum, cost) => sum + (cost[r] ?? 0), 0);
    if (paid) refund[r] = Math.floor(paid * CITY.demolish.refundShare);
  }
  return { ok: true, refund };
}
