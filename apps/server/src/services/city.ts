import {
  buildCity,
  isEnclosed,
  layoutPopularity,
  neighbourSpots,
  type CityInput,
  type CityLayout,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';

/** The player's drawn roads and built wall pieces. */
export async function loadCity(tx: Queryable, kingdomId: string): Promise<CityInput> {
  const roads = await tx.query<{ col: number; row: number }>(
    'select col, row from roads where kingdom_id = $1 order by row, col',
    [kingdomId],
  );
  const walls = await tx.query<{ kind: string; col: number; row: number }>(
    'select kind, col, row from fortifications where kingdom_id = $1',
    [kingdomId],
  );
  return { roads, walls };
}

interface CapitalRow {
  type: string;
  level: number;
  col: number | null;
  row: number | null;
  damage: number;
}

/** Everything placement depends on, from the database (buildings, orders, roads, walls). */
export async function loadLayout(
  tx: Queryable,
  kingdom: { id: string; capital_region_id: string | null },
): Promise<{ layout: CityLayout; buildings: CapitalRow[]; busy: Set<string> }> {
  const buildings = await tx.query<CapitalRow>(
    'select type, level, col, row, damage from buildings where kingdom_id = $1 and region_id = $2',
    [kingdom.id, kingdom.capital_region_id],
  );
  const queued = await tx.query<{ building_type: string; col: number | null; row: number | null }>(
    `select building_type, col, row from build_queue
     where kingdom_id = $1 and region_id = $2 and status in ('queued', 'in_progress')`,
    [kingdom.id, kingdom.capital_region_id],
  );
  const city = await loadCity(tx, kingdom.id);
  const layout = buildCity(
    kingdom.id,
    buildings,
    queued.map((q) => ({ type: q.building_type, col: q.col, row: q.row })),
    city,
  );
  return { layout, buildings, busy: new Set(queued.map((q) => q.building_type)) };
}

/**
 * Re-reads which capital buildings stand inside the drawn walls and stores it (buildings.outside_walls),
 * which raids and burns use. Call after walls, roads or buildings change.
 */
export async function recomputeExposure(
  tx: Queryable,
  kingdom: { id: string; capital_region_id: string | null },
): Promise<void> {
  if (!kingdom.capital_region_id) return;
  const { layout, buildings } = await loadLayout(tx, kingdom);
  const stored = await tx.query<{ type: string; outside_walls: boolean }>(
    'select type, outside_walls from buildings where kingdom_id = $1 and region_id = $2',
    [kingdom.id, kingdom.capital_region_id],
  );
  const flags = new Map(stored.map((b) => [b.type, b.outside_walls]));
  for (const b of buildings) {
    const rect = layout.rects.get(b.type);
    if (!rect) continue;
    const outside = !isEnclosed(rect, layout.enclosed);
    if (flags.get(b.type) === outside) continue;
    await tx.query(
      'update buildings set outside_walls = $4 where kingdom_id = $1 and region_id = $2 and type = $3',
      [kingdom.id, kingdom.capital_region_id, b.type, outside],
    );
  }
}

/** Popularity points from where the capital's buildings stand (market by the houses, workshops crowding them). */
export async function layoutMod(
  tx: Queryable,
  kingdom: { id: string; capital_region_id: string | null },
): Promise<number> {
  if (!kingdom.capital_region_id) return 0;
  const { layout } = await loadLayout(tx, kingdom);
  return layoutPopularity(neighbourSpots(layout)).total;
}

export type { UtcMillis };
