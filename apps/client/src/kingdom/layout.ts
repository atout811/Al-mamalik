/**
 * Capital grid (GDD: 20×20). Step 1 is visual only: buildings sit in the fixed slots of the
 * "starter" layout. Free placement and the other two starter layouts arrive with step 2.
 */
export const GRID = 20;

export interface Placed {
  type: string;
  level: number;
  /** Top-left cell. */
  col: number;
  row: number;
  /** Footprint in cells (square). */
  size: number;
}

/** Slots around the castle (cells 8–11), grouped: economy north, military south, civic east/west. */
const SLOTS: Record<string, { col: number; row: number; size: number }> = {
  castle: { col: 8, row: 8, size: 4 },
  houses: { col: 4, row: 8, size: 3 },
  storehouse: { col: 13, row: 8, size: 3 },
  granary: { col: 13, row: 12, size: 2 },
  farm: { col: 3, row: 3, size: 3 },
  woodcutter: { col: 7, row: 3, size: 2 },
  quarry: { col: 10, row: 3, size: 2 },
  mine: { col: 14, row: 3, size: 2 },
  stud_farm: { col: 16, row: 5, size: 3 },
  barracks: { col: 4, row: 13, size: 3 },
  archery_range: { col: 8, row: 14, size: 3 },
  stable: { col: 12, row: 15, size: 3 },
  siege_workshop: { col: 16, row: 14, size: 3 },
  blacksmith: { col: 1, row: 9, size: 2 },
  healer: { col: 16, row: 9, size: 2 },
  market: { col: 6, row: 6, size: 2 },
  embassy: { col: 1, row: 13, size: 2 },
  spy_den: { col: 1, row: 16, size: 2 },
  hero_hall: { col: 12, row: 5, size: 2 },
  watchtower: { col: 17, row: 1, size: 2 },
  fort: { col: 1, row: 1, size: 2 },
};

/** Footprint grows slowly with level so upgrades are visible even at a glance. */
export function layoutCapital(
  buildings: readonly { regionId: string; type: string; level: number }[],
  capitalRegionId: string | null,
): Placed[] {
  if (!capitalRegionId) return [];
  const out: Placed[] = [];
  for (const b of buildings) {
    if (b.regionId !== capitalRegionId || b.level < 1) continue;
    const slot = SLOTS[b.type];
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
