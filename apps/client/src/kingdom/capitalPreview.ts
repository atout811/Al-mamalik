import { FORTS, STARTER_LAYOUTS, type BuildingId } from '@mamalik/shared';
import type { KingdomView } from '../api.ts';

/** A read-only collection of visual states for the optional demo showcase. */
export function capitalPreview(kingdom: KingdomView): KingdomView {
  const regionId = kingdom.capitalRegionId;
  if (!regionId) return kingdom;
  const levels: Partial<Record<BuildingId, number>> = {
    castle: 7,
    houses: 4,
    farm: 2,
    barracks: 4,
    archery_range: 2,
    quarry: 1,
    granary: 2,
    market: 5,
    embassy: 2,
    woodcutter: 3,
    healer: 1,
    blacksmith: 2,
    mine: 1,
    stud_farm: 3,
    stable: 2,
    siege_workshop: 3,
    hero_hall: 2,
    watchtower: 3,
    spy_den: 1,
    fort: 4,
  };
  const ring = STARTER_LAYOUTS.find((layout) => layout.id === 'keep')?.pieces ?? [];
  const moat =
    STARTER_LAYOUTS.find((layout) => layout.id === 'moat')?.pieces.filter(
      (f) => f.kind === 'moat' && f.row === 19 && f.col > 0 && f.col < 19,
    ) ?? [];
  const waterCols = new Set(moat.map((f) => f.col));
  const anchor = kingdom.resources.wood.updatedAt;
  const startedAt = anchor - 24 * 60_000;
  const completesAt = anchor + 36 * 60_000;
  return {
    ...kingdom,
    buildings: Object.entries(levels).map(([type, level]) => ({ regionId, type, level })),
    queue: [
      {
        id: 'showcase-storehouse',
        regionId,
        type: 'storehouse',
        targetLevel: 1,
        status: 'in_progress',
        position: 1,
        startedAt,
        completesAt,
      },
      {
        id: 'showcase-farm',
        regionId,
        type: 'farm',
        targetLevel: 3,
        status: 'queued',
        position: 2,
        startedAt: null,
        completesAt: null,
      },
    ],
    fort: {
      order: {
        id: 'fort-showcase',
        place: [{ kind: 'wall_wood', col: 6, row: 1 }],
        startedAt,
        completesAt,
      },
      pieces: [
        ...ring.filter((f) => f.row !== 19 || !waterCols.has(f.col) || f.kind !== 'wall_stone'),
        ...moat.filter((f) => !ring.some((r) => r.kind === 'tower' && r.col === f.col && r.row === f.row)),
      ].map((f) => {
        const kind = f.row === 0 && f.col >= 4 && f.col <= 8 ? 'wall_wood' : f.kind;
        const damaged = kind === 'wall_stone' && f.col === 0 && f.row === 11;
        return { ...f, kind, hp: damaged ? 220 : FORTS[kind].hp };
      }),
    },
    garrison: { ...kingdom.garrison, wall: { archer: 12 }, gate: { spearman: 8 } },
  };
}
