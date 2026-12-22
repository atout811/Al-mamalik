import { describe, expect, it } from 'vitest';
import { castleCoast, isleCoast, isleLayout, ISLANDS_MAP } from '../config/mapgenIslands.ts';
import { MAPGEN } from '../config/mapgen.ts';
import { withLandmarks } from './landmarks.ts';
import { checkIslandsMap, generateIslandsMap, isleLinks, islePoints } from './mapgenIslands.ts';
import { generateKingdomsMap } from './mapgenKingdoms.ts';
import { adjacencyList } from './mapgenV2.ts';

describe('generateIslandsMap (prototype)', () => {
  for (let players = ISLANDS_MAP.minPlayers; players <= MAPGEN.maxPlayers; players++) {
    it(`${players} players: fair, nobody locked in, clear water between the islands`, () => {
      for (const seed of ['a', 'b', 'c', 'd'])
        expect(checkIslandsMap(generateIslandsMap(players, seed))).toEqual([]);
      const { islands } = generateIslandsMap(players, 'a');
      if (!islands) throw new Error('no islands');
      const sizes = islands.isles.map((i) => i.players);
      expect(sizes.reduce((a, b) => a + b)).toBe(players);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      // Every pair of lands keeps sea between it, and all of it is on the map.
      const ring = (r: (a: number) => number, x: number, y: number, turn: number) =>
        Array.from({ length: 160 }, (_, k) => {
          const a = (k / 160) * 2 * Math.PI;
          return [x + Math.cos(a + turn) * r(a), y + Math.sin(a + turn) * r(a)] as const;
        });
      const { castle } = islands;
      const lands = [
        ring((a) => castleCoast(castle.r, castle.arms, a), castle.x, castle.y, 0),
        ...islands.isles.map((i) =>
          ring((a) => isleCoast(i.players, a) * isleLayout(i.players).scale, i.x, i.y, i.turn),
        ),
        ...islands.islets.map((i) => ring(() => i.r, i.x, i.y, 0)),
      ];
      lands.forEach((land, i) => {
        for (const p of land) expect(Math.max(...p.map(Math.abs))).toBeLessThan(islands.span / 2);
        for (const other of lands.slice(0, i))
          for (const [x, y] of land)
            expect(Math.min(...other.map(([u, v]) => Math.hypot(x - u, y - v)))).toBeGreaterThan(0.12);
      });
    });
  }

  it.each([4, 5, 6])('an island of %i: land that touches is joined by a road or split by a ridge', (m) => {
    const pts = islePoints(m);
    const grid = 300;
    const cell = new Int16Array(grid * grid).fill(-1);
    const area = pts.map(() => 0);
    for (let j = 0; j < grid; j++)
      for (let i = 0; i < grid; i++) {
        const x = ((i + 0.5) / grid) * 2 - 1;
        const y = ((j + 0.5) / grid) * 2 - 1;
        if (Math.hypot(x, y) > isleCoast(m, Math.atan2(y, x))) continue;
        const d = pts.map(([u, v]) => (u - x) ** 2 + (v - y) ** 2);
        const best = d.indexOf(Math.min(...d));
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
    const { roads, walls } = isleLinks(m);
    const link = new Set([...roads, ...walls].map((e) => e.join(':')));
    for (const [k, len] of borders) if (!link.has(k)) expect(len, `extra ${k}`).toBeLessThan(grid * 0.027);
    for (const k of link) expect(borders.get(k) ?? 0, `missing ${k}`).toBeGreaterThan(grid * 0.03);
    const mean = area.reduce((a, b) => a + b) / area.length;
    expect(Math.min(...area) / mean).toBeGreaterThan(0.55);
    expect((area[0] ?? 0) / mean).toBeGreaterThan(1.1);
  });

  it('puts a tower on every island and islet and the castle on its own, with bridges as ordinary roads', () => {
    for (const players of [10, 13, 20]) {
      const map = withLandmarks(generateIslandsMap, players, 'x');
      const { islands } = map;
      if (!islands) throw new Error('no islands');
      expect(map.regions.filter((r) => r.landmark === 'tower')).toHaveLength(islands.isles.length * 2);
      expect(map.regions[islands.castle.region]?.landmark).toBe('castle');
      const adj = adjacencyList(map.regions.length, map.roads);
      expect(adj[islands.castle.region]).toHaveLength(islands.isles.length);
      const roads = new Set(map.roads.map((e) => e.join(':')));
      expect(islands.bridges).toHaveLength(islands.isles.length * 3);
      // An islet is reached from two islands, never from the same one twice.
      for (const { region } of islands.islets) {
        const homes = (adj[region] ?? []).map((r) => islands.isles.findIndex((i) => i.regions.includes(r)));
        expect(new Set(homes).size).toBe(2);
      }
      for (const b of islands.bridges) expect(roads.has(b.join(':'))).toBe(true);
    }
  });

  it('is deterministic, draws who shares an island, and stays one island for small rooms', () => {
    expect(generateIslandsMap(15, 's')).toEqual(generateIslandsMap(15, 's'));
    const capitals = (seed: string) => generateIslandsMap(15, seed).starts.map((s) => s.capital);
    expect(capitals('s')).not.toEqual(capitals('t'));
    expect(generateIslandsMap(9, 's')).toEqual(generateKingdomsMap(9, 's'));
  });
});
