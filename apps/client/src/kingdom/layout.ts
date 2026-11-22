/** Shared slots retain the full reserved footprint at every visual tier. */
import {
  buildCity,
  BUILDING_SLOTS,
  FORTS,
  isPlacedType,
  placedSize,
  resolveSpots,
  type FortKind,
} from '@mamalik/shared';
import { clamp01 } from '../ui/sceneArt.ts';

export { GRID } from '@mamalik/shared';

export interface Placed {
  type: string;
  level: number;
  col: number;
  row: number;
  size: number;
}

interface BuildOrder {
  regionId: string;
  type: string;
  targetLevel: number;
  status: 'queued' | 'in_progress';
  startedAt: number | null;
  completesAt: number | null;
}

export interface CapitalPlot extends Placed {
  order: BuildOrder | undefined;
}

export function plotAt<T extends Placed>(plots: readonly T[], col: number, row: number) {
  return plots.find(
    (plot) => col >= plot.col && col < plot.col + plot.size && row >= plot.row && row < plot.row + plot.size,
  );
}

export function layoutCapital(
  buildings: readonly { regionId: string; type: string; level: number }[],
  capitalRegionId: string | null,
  seed = '',
): Placed[] {
  return capitalPlots(buildings, capitalRegionId, [], seed)
    .filter((p) => p.level > 0)
    .map(({ type, level, col, row, size }) => ({ type, level, col, row, size }));
}

/**
 * Every building on the capital grid. Fixed slots always show (empty plots included). Production
 * buildings (farm, woodcutter, quarry, mine) only show once built or ordered, at the spot the player chose.
 */
export function capitalPlots(
  buildings: readonly {
    regionId: string;
    type: string;
    level: number;
    col?: number | null | undefined;
    row?: number | null | undefined;
  }[],
  capitalRegionId: string | null,
  orders: readonly (BuildOrder & { col?: number | null | undefined; row?: number | null | undefined })[] = [],
  seed = '',
): CapitalPlot[] {
  if (!capitalRegionId) return [];
  const levels = new Map(
    buildings.filter((b) => b.regionId === capitalRegionId).map((b) => [b.type, b.level]),
  );
  const queue = new Map(orders.filter((o) => o.regionId === capitalRegionId).map((o) => [o.type, o]));
  const here = buildings.filter((b) => b.regionId === capitalRegionId);
  const hereOrders = orders.filter((o) => o.regionId === capitalRegionId);
  const spots = resolveSpots(seed, here, hereOrders);
  // Every building stands where it was put (stored spot), else on its default slot.
  const city = buildCity(seed, here, hereOrders);
  const placed = [...spots].map(([type, spot]) => ({
    ...spot,
    size: placedSize(type),
    type,
    level: Math.max(0, levels.get(type) ?? 0),
    order: queue.get(type),
  }));
  return [
    ...Object.entries(BUILDING_SLOTS)
      .filter(([type]) => !isPlacedType(type))
      .map(([type, slot]) => ({
        ...slot,
        // an unbuilt building shows at its default slot (only drawn while the tray is open)
        col: city.rects.get(type)?.col ?? slot.col,
        row: city.rects.get(type)?.row ?? slot.row,
        type,
        level: Math.max(0, levels.get(type) ?? 0),
        order: queue.get(type),
      })),
    ...placed,
  ].sort((a, b) => a.row + a.size - (b.row + b.size) || a.col - b.col);
}

export function constructionProgress(start: number | null, end: number | null, now: number) {
  if (start === null || end === null || end <= start) return 0;
  return clamp01((now - start) / (end - start));
}

export function fortHealth(kind: FortKind, hp: number | undefined) {
  const max = FORTS[kind].hp;
  return hp === undefined || !max ? 1 : clamp01(hp / max);
}
