import { describe, expect, it } from 'vitest';
import { MAX_SEASON_PLAYERS, MIN_SEASON_PLAYERS, reserveWedgeCount } from '../config/map.ts';
import { generateMap, spreadOrder, type GeneratedMap } from './generateMap.ts';

function neighbours(map: GeneratedMap) {
  const graph = new Map<number, Set<number>>(map.regions.map((r) => [r.index, new Set()]));
  for (const e of map.edges) {
    graph.get(e.a)?.add(e.b);
    graph.get(e.b)?.add(e.a);
  }
  return graph;
}

function hops(graph: ReturnType<typeof neighbours>, from: number) {
  const dist = new Map([[from, 0]]);
  const queue = [from];
  for (const cur of queue) {
    for (const next of graph.get(cur) ?? []) {
      if (dist.has(next)) continue;
      dist.set(next, (dist.get(cur) ?? Infinity) + 1);
      queue.push(next);
    }
  }
  return dist;
}

const startingLand = (s: GeneratedMap['startSlots'][number]) => [s.capital, ...s.extras];
const seeds = ['desert', 'river', 'delta'];
const counts = Array.from(
  { length: MAX_SEASON_PLAYERS - MIN_SEASON_PLAYERS + 1 },
  (_, i) => i + MIN_SEASON_PLAYERS,
);

describe('map 2.0', () => {
  it('rejects invalid player and reserve counts', () => {
    expect(() => generateMap(2, 's')).toThrow(RangeError);
    expect(() => generateMap(21, 's')).toThrow(RangeError);
    expect(() => generateMap(4.5, 's')).toThrow(RangeError);
    expect(() => generateMap(20, 's', 1)).toThrow(RangeError);
  });

  it('changes the names with the seed', () => {
    expect(generateMap(6, 'a').regions.map((r) => r.name)).not.toEqual(
      generateMap(6, 'b').regions.map((r) => r.name),
    );
  });

  for (const players of counts) {
    it.each(seeds)(`gives ${players} players a fair map (%s)`, (seed) => {
      const map = generateMap(players, seed);
      const reserves = reserveWedgeCount(players);
      const wedges = players + reserves;
      const graph = neighbours(map);
      const citadel = map.regions.find((r) => r.terrain === 'great_citadel');
      if (!citadel) throw new Error('Missing Citadel');
      const gold = map.regions.filter((r) => r.terrain === 'gold_mine');
      const distancesToGold: number[] = [];
      const landByWedge = new Map(map.startSlots.flatMap((s) => startingLand(s).map((id) => [id, s.slot])));
      const borders = (id: number) =>
        new Set(
          [...(graph.get(id) ?? [])].flatMap((r) => {
            const wedge = landByWedge.get(r);
            return wedge === undefined ? [] : [wedge];
          }),
        );

      expect(map).toEqual(generateMap(players, seed));
      expect(map.regions).toHaveLength(8 * wedges + 1);
      expect(map.startSlots).toHaveLength(wedges);
      expect(map.reserveWedges).toHaveLength(reserves);
      expect(map.startSlots.map((s) => s.fillOrder).sort((a, b) => a - b)).toEqual(
        Array.from({ length: wedges }, (_, i) => i),
      );
      expect(new Set(map.regions.map((r) => r.name)).size).toBe(map.regions.length);
      expect(
        map.regions.every(
          (r) => !/\d$/.test(r.name) && r.mapX >= 0 && r.mapX <= 1 && r.mapY >= 0 && r.mapY <= 1,
        ),
      ).toBe(true);
      expect(map.regions.every((r) => !r.hasIron || r.terrain === 'mountain')).toBe(true);
      expect(new Set(map.edges.map(({ a, b }) => `${a}:${b}`)).size).toBe(map.edges.length);
      for (const { a, b, crossesRiver } of map.edges) {
        expect(a).toBeLessThan(b);
        expect(crossesRiver).toBe(map.regions[a]?.terrain === 'river' || map.regions[b]?.terrain === 'river');
        if (landByWedge.has(a) && landByWedge.has(b)) expect(landByWedge.get(a)).toBe(landByWedge.get(b));
      }
      expect(gold).toHaveLength(Math.max(1, Math.round(players / 3)));
      expect(gold.every((r) => !map.reserveWedges.includes(Math.floor((r.index - 1) / 8)))).toBe(true);
      expect(citadel.terrain).toBe('great_citadel');
      expect(citadel.neutralGarrison).toEqual({
        spearman: 60 + 6 * players,
        swordsman: 50 + 4 * players,
        archer: 50 + 5 * players,
      });
      for (const s of map.startSlots) {
        const dist = hops(graph, s.capital);
        const nearest = (test: (r: GeneratedMap['regions'][number]) => boolean) =>
          Math.min(...map.regions.filter(test).map((r) => dist.get(r.index) ?? Infinity));
        expect(dist.size).toBe(map.regions.length);
        expect(dist.get(citadel.index)).toBe(4);
        for (const other of map.startSlots.filter((o) => o !== s)) {
          expect(dist.get(other.capital)).toBeGreaterThanOrEqual(4);
        }
        expect(s.extras.map((i) => map.regions[i]?.terrain).sort()).toEqual(['forest', 'plains']);
        expect(s.extras.every((i) => dist.get(i) === 1)).toBe(true);
        expect(nearest((r) => r.terrain === 'plains' || r.terrain === 'river')).toBe(0);
        expect(nearest((r) => r.terrain === 'forest')).toBe(1);
        expect(nearest((r) => r.terrain === 'mountain')).toBe(1);
        expect(nearest((r) => r.hasIron)).toBe(1);
        expect(nearest((r) => r.terrain === 'pasture')).toBe(2);
        const neutral = map.regions.filter((r) => !landByWedge.has(r.index));
        const home = neutral.filter((r) => {
          const owners = borders(r.index);
          return owners.size === 1 && owners.has(s.slot);
        });
        expect(home.map((r) => [r.terrain, r.hasIron, r.neutralGarrison])).toEqual([
          ['mountain', true, {}],
          ['river', false, { spearman: 6, archer: 2 }],
        ]);
        expect(home.every((r) => dist.get(r.index) === 1)).toBe(true);
        expect(neutral.filter((r) => (dist.get(r.index) ?? Infinity) <= 2).length).toBeGreaterThanOrEqual(4);

        if (!s.isReserve) {
          expect(
            nearest(
              (r) => !startingLand(s).includes(r.index) && Object.values(r.neutralGarrison).some(Boolean),
            ),
          ).toBe(1);
          distancesToGold.push(Math.min(...gold.map((r) => dist.get(r.index) ?? Infinity)));
        } else {
          for (const id of startingLand(s))
            expect(map.regions[id]?.neutralGarrison).toEqual({ spearman: 24 });
          const shared = new Map<number, number>();
          for (const id of startingLand(s).flatMap((r) => [...(graph.get(r) ?? [])])) {
            for (const slot of borders(id)) {
              if (slot !== s.slot && !landByWedge.has(id)) shared.set(slot, (shared.get(slot) ?? 0) + 1);
            }
          }
          const left = (s.slot - 1 + wedges) % wedges;
          const right = (s.slot + 1) % wedges;
          expect(shared).toEqual(
            new Map([
              [left, 1],
              [right, 1],
            ]),
          );
          expect(map.reserveWedges).not.toContain(left);
          expect(map.reserveWedges).not.toContain(right);
        }
      }
      expect(Math.max(...distancesToGold) - Math.min(...distancesToGold)).toBeLessThanOrEqual(1);
    });
  }

  it('starts with opposite wedges when the whole ring is occupied', () => {
    expect(spreadOrder(8).slice(0, 4)).toEqual([0, 4, 2, 6]);
  });
});
