import { describe, expect, it } from 'vitest';
import { KINGDOMS_MAP, kingdomsCoast } from '../config/mapgenKingdoms.ts';
import { MAPGEN } from '../config/mapgen.ts';
import { checkKingdomsMap, generateKingdomsMap, kingdomRegion } from './mapgenKingdoms.ts';
import { adjacencyList, hops, type SeasonMapV2 } from './mapgenV2.ts';

/** Land share per region and the pairs that touch, read from a fine grid of the drawn map (nearest centre). */
function drawn(map: SeasonMapV2, grid = 260) {
  const pts = map.regions.map((r) => [
    (r.x - 0.5) / MAPGEN.layout.drawRadius,
    (r.y - 0.5) / MAPGEN.layout.drawRadius,
  ]);
  const [cx = 0, cy = 0] = pts[0] ?? [];
  const turn = Math.atan2(cy, cx);
  const cell = new Int16Array(grid * grid).fill(-1);
  const area = pts.map(() => 0);
  for (let j = 0; j < grid; j++)
    for (let i = 0; i < grid; i++) {
      const x = ((i + 0.5) / grid) * 2 - 1;
      const y = ((j + 0.5) / grid) * 2 - 1;
      if (Math.hypot(x, y) > kingdomsCoast(map.players, Math.atan2(y, x) - turn)) continue;
      let best = 0;
      let bestD = Infinity;
      pts.forEach(([px = 0, py = 0], k) => {
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < bestD) [bestD, best] = [d, k];
      });
      cell[j * grid + i] = best;
      area[best] = (area[best] ?? 0) + 1;
    }
  const borders = new Map<string, number>();
  for (let j = 0; j + 1 < grid; j++)
    for (let i = 0; i + 1 < grid; i++) {
      const a = cell[j * grid + i] ?? -1;
      for (const b of [cell[j * grid + i + 1] ?? -1, cell[(j + 1) * grid + i] ?? -1])
        if (a >= 0 && b >= 0 && a !== b) {
          const k = a < b ? `${a}:${b}` : `${b}:${a}`;
          borders.set(k, (borders.get(k) ?? 0) + 1);
        }
    }
  const sum = area.reduce((s, x) => s + x, 0);
  return { area: area.map((x) => (x / sum) * area.length), borders, grid };
}

describe('generateKingdomsMap (prototype)', () => {
  for (let players = MAPGEN.minPlayers; players <= MAPGEN.maxPlayers; players++) {
    it(`${players} players: fair, nobody locked in, and drawn as its roads say`, () => {
      for (const seed of ['a', 'b', 'c'])
        expect(checkKingdomsMap(generateKingdomsMap(players, seed))).toEqual([]);
      const map = generateKingdomsMap(players, 'a');
      const { area, borders, grid } = drawn(map);
      const link = new Set([...map.roads, ...(map.walls ?? [])].map((e) => e.join(':')));
      // Land that touches is joined by a road or split by a mountain ridge; nothing else touches (a corner may).
      for (const [k, len] of borders) if (!link.has(k)) expect(len, `extra ${k}`).toBeLessThan(grid * 0.02);
      for (const k of link) expect(borders.get(k) ?? 0, `missing ${k}`).toBeGreaterThan(grid * 0.015);
      const cap = area[kingdomRegion(players, 'capital', 0)] ?? 0;
      expect(Math.min(...area)).toBeGreaterThan(0.45);
      expect(cap).toBeGreaterThan(1.1);
    });
  }

  it('is deterministic, and keeps the same contested land as the round map', () => {
    expect(generateKingdomsMap(6, 's')).toEqual(generateKingdomsMap(6, 's'));
    expect(generateKingdomsMap(6, 's')).not.toEqual(generateKingdomsMap(6, 't'));
    expect(KINGDOMS_MAP.regionsPerPlayer - 1).toBe(MAPGEN.regionsPerPlayer - 1 - MAPGEN.startExtras);
    const m = generateKingdomsMap(6, 's');
    expect(m.regions.filter((r) => r.startOf === null)).toHaveLength(19);
  });

  it('puts one shared border region between neighbours and the middle equally far from all', () => {
    for (const players of [3, 6, 12, 20]) {
      const m = generateKingdomsMap(players, 's');
      const adj = adjacencyList(m.regions.length, m.roads);
      const d = m.starts.map((s) => hops(adj, s.capital));
      expect(d.map((x) => x[m.regions.length - 1])).toEqual(m.starts.map(() => 3));
      expect(d[0]?.[m.starts[1]?.capital ?? -1]).toBe(2);
      expect(m.starts.every((s) => adj[s.capital]?.length === 3)).toBe(true);
    }
  });
});
