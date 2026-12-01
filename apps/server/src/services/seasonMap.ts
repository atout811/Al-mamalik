/**
 * The seam between starting a season and making its map. Step 2 uses a placeholder built from the v1
 * generator (graph and layout only); step 3 (mapgen-v2) replaces `placeholderMap` with the real generator
 * (richness, sites, slots, bandits) and keeps `insertSeasonMap` as the one writer.
 */
import { generateMap } from '@mamalik/shared';
import type { Queryable } from '../db.ts';

export type MapTerrain = 'plains' | 'forest' | 'mountain' | 'river';

export interface SeasonMapPlan {
  readonly regions: readonly {
    name: string;
    terrain: MapTerrain;
    richness: 'poor' | 'normal' | 'rich';
    x: number;
    y: number;
  }[];
  /** Region indexes, a < b. */
  readonly edges: readonly (readonly [number, number])[];
  /** Capital region index per start seat, in the order seats are handed out. */
  readonly starts: readonly number[];
}

export type MapMaker = (players: number, seed: string) => SeasonMapPlan;

const V2_TERRAIN = new Set<string>(['plains', 'forest', 'mountain', 'river']);

/** Placeholder until step 3: the v1 wedge layout, terrains folded into the four v2 arena terrains. */
export const placeholderMap: MapMaker = (players, seed) => {
  const map = generateMap(players, seed, 0);
  const starts = [...map.startSlots]
    .sort((a, b) => a.fillOrder - b.fillOrder)
    .map((s) => s.capital)
    .slice(0, players);
  return {
    regions: map.regions.map((r) => ({
      name: r.name,
      terrain: V2_TERRAIN.has(r.terrain) ? (r.terrain as MapTerrain) : 'plains',
      richness: r.ring === 'inner' || r.ring === 'citadel' ? 'rich' : 'normal',
      x: Math.min(1, Math.max(0, r.mapX)),
      y: Math.min(1, Math.max(0, r.mapY)),
    })),
    edges: map.edges.map((e) => [e.a, e.b] as const),
    starts,
  };
};

/** Writes the plan's regions and roads; returns the new region ids by plan index. */
export async function insertSeasonMap(
  tx: Queryable,
  seasonId: string,
  plan: SeasonMapPlan,
): Promise<string[]> {
  const ids: string[] = [];
  for (const [i, r] of plan.regions.entries()) {
    const slot = plan.starts.indexOf(i);
    const [row] = await tx.query<{ id: string }>(
      `insert into regions (season_id, name, terrain, richness, start_slot, map_x, map_y)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [seasonId, r.name, r.terrain, r.richness, slot >= 0 ? slot + 1 : null, r.x, r.y],
    );
    if (!row) throw new Error('region insert returned no row');
    ids.push(row.id);
  }
  for (const [a, b] of plan.edges) {
    const [ra, rb] = [ids[a], ids[b]].sort() as [string, string];
    await tx.query(
      'insert into region_adjacency (season_id, region_a, region_b) values ($1, $2, $3) on conflict do nothing',
      [seasonId, ra, rb],
    );
  }
  return ids;
}
