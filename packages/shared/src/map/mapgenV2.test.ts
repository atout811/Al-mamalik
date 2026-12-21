/* eslint-disable @typescript-eslint/no-non-null-assertion -- test lookups into generated maps */
import { describe, expect, it } from 'vitest';
import { MAPGEN } from '../config/mapgen.ts';
import {
  adjacencyList,
  checkSeasonMap,
  delaunayEdges,
  generateSeasonMap,
  hops,
  isConnected,
  nearShares,
  nearStars,
  type SeasonMapV2,
} from './mapgenV2.ts';

const stars = (m: SeasonMapV2, i: number) => (m.regions[i]?.sites ?? []).reduce((s, x) => s + x.stars, 0);
const troops = (m: SeasonMapV2, i: number) =>
  Object.values(m.regions[i]?.bandits ?? {}).reduce((s, x) => s + (x ?? 0), 0);

describe('generateSeasonMap', () => {
  it('excludes pastures from starter, regular and rare sites', () => {
    for (const players of [3, 8, 20]) {
      const map = generateSeasonMap(players, 'new-season');
      expect(map.regions.flatMap((r) => r.sites.map((s) => s.kind))).not.toContain('pasture');
    }
  });

  it('is deterministic: same seed, same map; another seed, another map', () => {
    expect(generateSeasonMap(8, 'seed-1')).toEqual(generateSeasonMap(8, 'seed-1'));
    expect(generateSeasonMap(8, 'seed-1')).not.toEqual(generateSeasonMap(8, 'seed-2'));
  });

  it('rejects player counts outside 3–20', () => {
    expect(() => generateSeasonMap(2, 'x')).toThrow(RangeError);
    expect(() => generateSeasonMap(21, 'x')).toThrow(RangeError);
    expect(() => generateSeasonMap(4.5, 'x')).toThrow(RangeError);
  });

  it('puts gold veins on some normal land, uncommonly (decisions.md 2026-12-07)', () => {
    let neutral = 0;
    let gold = 0;
    for (let s = 0; s < 20; s++) {
      for (const r of generateSeasonMap(8, `gold-${s}`).regions) {
        if (r.startOf !== null || r.richness === 'rich') continue;
        neutral++;
        gold += r.sites.filter((x) => x.kind === 'gold_vein').length;
      }
    }
    expect(gold).toBeGreaterThan(0);
    expect(gold / neutral).toBeLessThan(0.25);
  });

  it('gives every capital one 2★ site of each resource (comeback from the capital alone)', () => {
    const kinds = ['farmland', 'forest', 'quarry', 'iron_mine', 'gold_vein'];
    for (const players of [3, 8, 20]) {
      for (const seed of ['cap-a', 'cap-b', 'cap-c']) {
        const m = generateSeasonMap(players, seed);
        for (const s of m.starts) {
          const sites = m.regions[s.capital]!.sites;
          expect(sites).toHaveLength(5);
          for (const k of kinds) {
            const of = sites.filter((x) => x.kind === k);
            expect(of).toHaveLength(1);
            expect(of[0]!.stars).toBe(2);
          }
        }
      }
    }
  });

  for (const players of [3, 8, 12, 20]) {
    describe(`${players} players`, () => {
      const maps = ['alpha', 'beta', 'gamma'].map((seed) => generateSeasonMap(players, seed));

      it('keeps every rule (checkSeasonMap)', () => {
        for (const m of maps) expect(checkSeasonMap(m)).toEqual([]);
      });

      it('is one connected landmass of about 6 regions per player', () => {
        for (const m of maps) {
          expect(m.regions).toHaveLength(players * MAPGEN.regionsPerPlayer + 1);
          expect(isConnected(adjacencyList(m.regions.length, m.roads))).toBe(true);
          for (const r of m.regions) expect(Math.hypot(r.x - 0.5, r.y - 0.5)).toBeLessThanOrEqual(0.5);
        }
      });

      it('gives every player the same start: same stars, evenly spaced capitals, two neighbours owned', () => {
        for (const m of maps) {
          const adj = adjacencyList(m.regions.length, m.roads);
          const area = m.starts.map((s) => [s.capital, ...s.extras].reduce((t, i) => t + stars(m, i), 0));
          expect(new Set(area).size).toBe(1);
          const dist = m.starts.map((s) => hops(adj, s.capital));
          const ring = m.starts.map((s) => dist[s.seat]?.[m.starts[(s.seat + 1) % players]!.capital]);
          expect(new Set(ring).size).toBe(1);
          expect(ring[0]).toBeGreaterThanOrEqual(MAPGEN.layout.minCapitalHops);
          for (const s of m.starts) {
            expect(s.extras).toHaveLength(2);
            for (const e of s.extras) expect(adj[s.capital]).toContain(e);
            expect(m.regions[s.capital]?.startOf).toBe(s.seat);
          }
        }
      });

      it('balances the land around each capital (stars within two roads, shared on ties)', () => {
        for (const m of maps) {
          const adj = adjacencyList(m.regions.length, m.roads);
          const dist = m.starts.map((s) => hops(adj, s.capital));
          const neutral = m.regions.filter((r) => r.startOf === null).map((r) => r.index);
          const near = nearStars(players, nearShares(dist, neutral), (i) => stars(m, i));
          expect(Math.max(...near) - Math.min(...near)).toBeLessThan(1e-9);
          // Every player has a rich region within three roads.
          for (const d of dist)
            expect(
              Math.min(...m.regions.filter((r) => r.richness === 'rich').map((r) => d[r.index]!)),
            ).toBeLessThanOrEqual(3);
        }
      });

      it('puts rich land in the middle and between players, and poor land on the coast', () => {
        for (const m of maps) {
          const middle = m.regions[m.regions.length - 1]!;
          expect(middle.richness).toBe('rich');
          const radius = (r: { x: number; y: number }) => Math.hypot(r.x - 0.5, r.y - 0.5);
          const mean = (tier: string) => {
            const list = m.regions.filter((r) => r.richness === tier && r.startOf === null);
            return list.reduce((s, r) => s + radius(r), 0) / list.length;
          };
          expect(mean('poor')).toBeGreaterThan(mean('rich'));
          const adj = adjacencyList(m.regions.length, m.roads);
          const d0 = hops(adj, m.starts[0]!.capital);
          const d1 = hops(adj, m.starts[1]!.capital);
          // Some rich region sits as close to seat 0 as to seat 1 (give or take a road).
          expect(
            m.regions.some(
              (r) => r.richness === 'rich' && r !== middle && Math.abs(d0[r.index]! - d1[r.index]!) <= 1,
            ),
          ).toBe(true);
        }
      });

      it('fills regions by tier: sites, stars, rare 3★, gold veins, slots', () => {
        for (const m of maps) {
          for (const r of m.regions) {
            for (const s of r.sites) expect([1, 2, 3]).toContain(s.stars);
            const capital = r.capitalOf !== null;
            expect(r.slots).toBeGreaterThanOrEqual(1 + (capital ? 2 : 0));
            expect(r.slots).toBeLessThanOrEqual(2 + (capital ? 2 : 0));
            if (r.startOf !== null) continue;
            const { min, max } = MAPGEN.sitesPerTier[r.richness];
            expect(r.sites.length).toBeGreaterThanOrEqual(min);
            expect(r.sites.length).toBeLessThanOrEqual(max);
            if (r.richness === 'rich') expect(r.sites.some((s) => s.stars === 3)).toBe(true);
          }
        }
      });

      it('holds neutral land with bandits that grow with richness', () => {
        for (const m of maps) {
          const avg = (tier: string) => {
            const list = m.regions.filter((r) => r.startOf === null && r.richness === tier);
            return list.reduce((s, r) => s + troops(m, r.index), 0) / list.length;
          };
          for (const r of m.regions) {
            if (r.startOf === null) expect(troops(m, r.index)).toBeGreaterThan(0);
            else expect(r.bandits).toEqual({});
          }
          expect(avg('rich')).toBeGreaterThan(avg('normal'));
          expect(avg('normal')).toBeGreaterThan(avg('poor'));
        }
      });
    });
  }
});

describe('delaunayEdges', () => {
  it('links a triangle and leaves out the zero-length diagonal of a square', () => {
    expect(
      delaunayEdges([
        [0, 0],
        [1, 0],
        [0, 1],
      ]),
    ).toEqual([
      [0, 1],
      [0, 2],
      [1, 2],
    ]);
    const square = delaunayEdges([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
    expect(square).toEqual([
      [0, 1],
      [0, 3],
      [1, 2],
      [2, 3],
    ]);
  });
});
