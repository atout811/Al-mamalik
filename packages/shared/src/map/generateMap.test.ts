import { describe, expect, it } from 'vitest';
import { MAX_SEASON_PLAYERS, MIN_SEASON_PLAYERS } from '../config/map.ts';
import { generateMap, spreadOrder, type GeneratedMap } from './generateMap.ts';

function neighbours(map: GeneratedMap): Map<number, Set<number>> {
  const adj = new Map<number, Set<number>>(map.regions.map((r) => [r.index, new Set()]));
  for (const e of map.edges) {
    adj.get(e.a)?.add(e.b);
    adj.get(e.b)?.add(e.a);
  }
  return adj;
}

function hops(map: GeneratedMap, from: number): Map<number, number> {
  const adj = neighbours(map);
  const dist = new Map([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift() as number;
    for (const n of adj.get(cur) ?? []) {
      if (!dist.has(n)) {
        dist.set(n, (dist.get(cur) ?? 0) + 1);
        queue.push(n);
      }
    }
  }
  return dist;
}

const playerCounts = Array.from(
  { length: MAX_SEASON_PLAYERS - MIN_SEASON_PLAYERS + 1 },
  (_, i) => i + MIN_SEASON_PLAYERS,
);

describe('generateMap', () => {
  it('is deterministic for the same players and seed', () => {
    expect(generateMap(5, 'test')).toEqual(generateMap(5, 'test'));
  });

  it('changes with the seed', () => {
    const a = generateMap(6, 'a').regions.map((r) => r.name);
    const b = generateMap(6, 'b').regions.map((r) => r.name);
    expect(a).not.toEqual(b);
  });

  it('rejects player counts out of range', () => {
    expect(() => generateMap(MIN_SEASON_PLAYERS - 1, 's')).toThrow(RangeError);
    expect(() => generateMap(MAX_SEASON_PLAYERS + 1, 's')).toThrow(RangeError);
    expect(() => generateMap(4.5, 's')).toThrow(RangeError);
  });

  describe.each(playerCounts)('with %i players', (P) => {
    const map = generateMap(P, `seed-${P}`);
    const adj = neighbours(map);

    it('has 6 regions per player plus the citadel', () => {
      expect(map.regions).toHaveLength(6 * P + 1);
      expect(map.regions.filter((r) => r.terrain === 'great_citadel')).toHaveLength(1);
    });

    it('has unique region names', () => {
      expect(new Set(map.regions.map((r) => r.name)).size).toBe(map.regions.length);
    });

    it('stores each edge once with a < b', () => {
      const keys = map.edges.map((e) => `${e.a}-${e.b}`);
      expect(new Set(keys).size).toBe(keys.length);
      for (const e of map.edges) expect(e.a).toBeLessThan(e.b);
    });

    it('is connected', () => {
      expect(hops(map, 0).size).toBe(map.regions.length);
    });

    it('gives every slot a capital next to both of its starting regions', () => {
      expect(map.startSlots).toHaveLength(P);
      for (const s of map.startSlots) {
        for (const extra of s.extras) expect(adj.get(s.capital)?.has(extra)).toBe(true);
      }
    });

    it("never lets one player's starting land touch another's", () => {
      const owner = new Map<number, number>();
      for (const s of map.startSlots) for (const r of [s.capital, ...s.extras]) owner.set(r, s.slot);
      for (const e of map.edges) {
        const oa = owner.get(e.a);
        const ob = owner.get(e.b);
        if (oa !== undefined && ob !== undefined) expect(oa).toBe(ob);
      }
    });

    it('puts every capital the same distance from the citadel and from the nearest other capital', () => {
      const citadel = map.regions.findIndex((r) => r.terrain === 'great_citadel');
      const toCitadel = map.startSlots.map((s) => hops(map, s.capital).get(citadel));
      expect(new Set(toCitadel).size).toBe(1);
      const nearestCapital = map.startSlots.map((s) => {
        const d = hops(map, s.capital);
        return Math.min(...map.startSlots.filter((o) => o !== s).map((o) => d.get(o.capital) ?? Infinity));
      });
      expect(new Set(nearestCapital)).toEqual(new Set([2]));
    });

    it('has about one gold mine per three players', () => {
      const gold = map.regions.filter((r) => r.terrain === 'gold_mine').length;
      expect(gold).toBe(Math.max(1, Math.floor(P / 3)));
    });

    it('gives every player one plains and one forest to start', () => {
      for (const s of map.startSlots) {
        const terrains = s.extras.map((i) => map.regions[i]?.terrain).sort();
        expect(terrains).toEqual(['forest', 'plains']);
      }
    });

    it('only flags iron on mountains', () => {
      for (const r of map.regions) if (r.hasIron) expect(r.terrain).toBe('mountain');
    });

    it('marks every edge touching a riverbank as a river crossing', () => {
      for (const e of map.edges) {
        const river = map.regions[e.a]?.terrain === 'river' || map.regions[e.b]?.terrain === 'river';
        expect(e.crossesRiver).toBe(river);
      }
    });

    it('keeps drawn positions inside the unit square', () => {
      for (const r of map.regions) {
        expect(r.mapX).toBeGreaterThanOrEqual(0);
        expect(r.mapX).toBeLessThanOrEqual(1);
        expect(r.mapY).toBeGreaterThanOrEqual(0);
        expect(r.mapY).toBeLessThanOrEqual(1);
      }
    });

    it('guards every region with bandits', () => {
      for (const r of map.regions) {
        expect(Object.values(r.neutralGarrison).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
      }
    });

    it('fill orders are a permutation of the slots', () => {
      expect(map.startSlots.map((s) => s.fillOrder).sort((a, b) => a - b)).toEqual(
        Array.from({ length: P }, (_, i) => i),
      );
    });
  });
});

describe('spreadOrder', () => {
  it('puts the second player opposite the first', () => {
    expect(spreadOrder(8).slice(0, 4)).toEqual([0, 4, 2, 6]);
  });

  it('is a permutation', () => {
    for (const n of [1, 3, 5, 12, 16]) {
      expect([...spreadOrder(n)].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  });
});
