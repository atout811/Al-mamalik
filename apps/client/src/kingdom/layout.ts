/** Shared slots retain the full reserved footprint at every visual tier. */
import { BUILDING_SLOTS, FORTS, type BuildingId, type FortKind } from '@mamalik/shared';
import { clamp01, pigment } from '../ui/sceneArt.ts';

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
): Placed[] {
  return capitalPlots(buildings, capitalRegionId)
    .filter((p) => p.level > 0)
    .map(({ type, level, col, row, size }) => ({ type, level, col, row, size }));
}

export function capitalPlots(
  buildings: readonly { regionId: string; type: string; level: number }[],
  capitalRegionId: string | null,
  orders: readonly BuildOrder[] = [],
): CapitalPlot[] {
  if (!capitalRegionId) return [];
  const levels = new Map(
    buildings.filter((b) => b.regionId === capitalRegionId).map((b) => [b.type, b.level]),
  );
  const queue = new Map(orders.filter((o) => o.regionId === capitalRegionId).map((o) => [o.type, o]));
  return Object.entries(BUILDING_SLOTS)
    .map(([type, slot]) => ({
      ...slot,
      type,
      level: Math.max(0, levels.get(type) ?? 0),
      order: queue.get(type),
    }))
    .sort((a, b) => a.row + a.size - (b.row + b.size) || a.col - b.col);
}

export function plotLook(level: number) {
  return {
    scale: Math.min(1.17, 0.82 + 0.035 * Math.max(0, level - 1)),
    tier: level >= 7 ? 3 : level >= 4 ? 2 : 1,
  };
}

export function constructionProgress(start: number | null, end: number | null, now: number) {
  if (start === null || end === null || end <= start) return 0;
  return clamp01((now - start) / (end - start));
}

export function fortHealth(kind: FortKind, hp: number | undefined) {
  const max = FORTS[kind].hp;
  return hp === undefined || !max ? 1 : clamp01(hp / max);
}

export const BUILDING_COLOURS = {
  castle: pigment.tile,
  houses: pigment.clay,
  storehouse: pigment.wood,
  granary: pigment.wheat,
  farm: pigment.wheat,
  woodcutter: pigment.olive,
  quarry: pigment.ash,
  mine: pigment.shadow,
  stud_farm: pigment.adobe,
  barracks: pigment.rust,
  archery_range: pigment.olive,
  stable: pigment.walnut,
  siege_workshop: pigment.wood,
  blacksmith: pigment.ink,
  healer: pigment.tile,
  market: pigment.gold,
  embassy: pigment.lapis,
  spy_den: pigment.violet,
  hero_hall: pigment.plum,
  watchtower: pigment.sand,
  fort: pigment.adobe,
} satisfies Record<BuildingId, number>;
