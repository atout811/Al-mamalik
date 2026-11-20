/** Capital grid view helpers. Slots and GRID live in shared (the server validates fortifications against them). */
import { BUILDING_SLOTS } from '@mamalik/shared';

export { GRID } from '@mamalik/shared';

export interface Placed {
  type: string;
  level: number;
  /** Top-left cell. */
  col: number;
  row: number;
  /** Footprint in cells (square). */
  size: number;
}

/** Footprint grows slowly with level so upgrades are visible even at a glance. */
export function layoutCapital(
  buildings: readonly { regionId: string; type: string; level: number }[],
  capitalRegionId: string | null,
): Placed[] {
  if (!capitalRegionId) return [];
  const out: Placed[] = [];
  for (const b of buildings) {
    if (b.regionId !== capitalRegionId || b.level < 1) continue;
    const slot = BUILDING_SLOTS[b.type];
    if (slot) out.push({ type: b.type, level: b.level, ...slot });
  }
  return out.sort((a, b) => a.row + a.size - (b.row + b.size) || a.col - b.col);
}

/** Roof/wall pigments per building family (manuscript palette). */
export const BUILDING_COLOURS: Record<string, number> = {
  castle: 0xc9a24a,
  houses: 0xb5683a,
  storehouse: 0x8a6a3c,
  granary: 0xd2b45c,
  farm: 0x7ea04d,
  woodcutter: 0x4f7a3a,
  quarry: 0x9a9488,
  mine: 0x5d5448,
  stud_farm: 0x9c6b3a,
  barracks: 0xa8321f,
  archery_range: 0x3f7f4f,
  stable: 0x7a4a22,
  siege_workshop: 0x6a4a2a,
  blacksmith: 0x4a4a52,
  healer: 0x2f8a8a,
  market: 0xd98a1e,
  embassy: 0x2b4c9b,
  spy_den: 0x3a2a4a,
  hero_hall: 0x6d3a7a,
  watchtower: 0x8a8a7a,
  fort: 0x7a7a6a,
};
