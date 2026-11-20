/**
 * Capital grid (GDD: 20×20). Every building has a fixed slot (its footprint is reserved even before
 * it is built), so fortifications can never be planned over a future building.
 */
export const GRID = 20;

export interface Slot {
  /** Top-left cell. */
  readonly col: number;
  readonly row: number;
  /** Footprint in cells (square). */
  readonly size: number;
}

/** Slots around the castle (cells 8–11), grouped: economy north, military south, civic east/west. */
export const BUILDING_SLOTS: Readonly<Record<string, Slot>> = {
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

export const cellKey = (col: number, row: number) => `${col},${row}`;

/** Every cell covered by a building slot. */
export function buildingCells(): ReadonlySet<string> {
  const out = new Set<string>();
  for (const s of Object.values(BUILDING_SLOTS)) {
    for (let r = s.row; r < s.row + s.size; r++) {
      for (let c = s.col; c < s.col + s.size; c++) out.add(cellKey(c, r));
    }
  }
  return out;
}
