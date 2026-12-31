import { describe, expect, it } from 'vitest';
import { duel, HABITS, player } from './bots.ts';
import { goesOn, OrdersSchema, play, replay, type Order } from './orders.ts';
import { built, CAMPS, fair } from './plan.ts';
import { ARMY, GARRISON, menIn, outcome, pick, start, step, type Battle, type Setup } from './rules.ts';

const setup: Setup = {
  ...duel(CAMPS.gate),
  terrain: 'mountain',
  attack: { army: ARMY, levels: { archer: 3 }, ally: { kind: 'sapper', men: 20, level: 2 } },
};

/** A battle led by the computer, and what it did, written down as the phone writes it. */
function recorded(s: Setup, seed: number): { b: Battle; orders: Order[] } {
  const b = start(s, seed);
  const act = player(HABITS['bait left'] ?? { first: { x: 50, who: [] }, then: [50], gap: 0 }, seed);
  const orders: Order[] = [];
  while (b.won === null) {
    const n = b.events.length;
    const used = new Set(b.squads.filter((q) => q.used).map((q) => q.id));
    act(b);
    for (const q of b.squads) {
      if (q.used && !used.has(q.id) && q.card !== null) orders.push({ do: 'skill', t: b.t, card: q.card });
    }
    for (const e of b.events.slice(n))
      if (e.what === 'drop')
        orders.push({ do: 'drop', t: e.t, card: b.squads[e.squad ?? 0]?.card ?? 0, x: e.x, y: e.y });
    step(b);
  }
  return { b, orders };
}

describe('assault orders', () => {
  it('the server fights the same battle from the orders alone, after they went through JSON', () => {
    for (let seed = 1; seed < 6; seed++) {
      const { b, orders } = recorded(setup, seed);
      const sent = OrdersSchema.parse(JSON.parse(JSON.stringify(orders)));
      expect(replay(JSON.parse(JSON.stringify(setup)) as Setup, seed, sent)).toEqual(b);
    }
  });

  it('a phone that comes back goes on from where it was', () => {
    const { b, orders } = recorded(setup, 3);
    const half = play(start(setup, 3), orders.slice(0, 4), orders[3]?.t ?? 0);
    expect(play(half, orders.slice(3))).toEqual(b);
  });

  it('orders only grow', () => {
    const a: Order = { do: 'drop', t: 0, card: 0, x: 50, y: 20 };
    const c: Order = { do: 'skill', t: 5000, card: 0 };
    expect([goesOn([a], [a, c]), goesOn([a, c], [a]), goesOn([a], [c])]).toEqual([true, false, false]);
  });

  it('nobody sent in is nobody lost, and the land is not taken', () => {
    const o = outcome(replay(setup, 1, []));
    expect(o).toEqual({
      won: false,
      lost: { attacker: {}, defender: {} },
      allies: { attacker: 20, defender: 0 },
    });
    expect(outcome(replay(setup, 1, [{ do: 'leave', t: 0 }]))).toEqual(o);
  });

  it('the dead are counted by kind, the ally apart', () => {
    const o = outcome(recorded(setup, 2).b);
    expect(menIn(o.lost.defender)).toBeGreaterThan(0);
    expect(o.lost.attacker.sapper).toBeUndefined();
    expect(o.allies.attacker).toBeLessThanOrEqual(20);
  });

  it('higher levels, and the land a soldier likes, make him stronger', () => {
    const one = (s: Partial<Setup>) => start({ ...duel(CAMPS.gate), ...s }, 1).squads[0];
    const plain = one({ defence: { army: { archer: 16 } } });
    const trained = one({ defence: { army: { archer: 16 }, levels: { archer: 3 } } });
    const high = one({ defence: { army: { archer: 16 } }, terrain: 'mountain' });
    expect((trained?.max ?? 0) / (plain?.max ?? 1)).toBeCloseTo(1.1);
    expect(high?.range).toBeGreaterThan(plain?.range ?? 0);
  });

  it('an army larger than a hundred sends a hundred, every kind by its share', () => {
    const p = pick({ archer: 75, shieldbearer: 74, hakim: 1 });
    expect(menIn(p)).toBe(100);
    expect(p.archer).toBe(50);
    expect(pick(GARRISON)).toBe(GARRISON);
  });

  it("a fort's pieces stand one for each level", () => {
    const p = { ...CAMPS.flag, fort: [22, 26, 27] };
    expect(fair(p)).toBe(true);
    expect([0, 1, 3].map((n) => built(p, n).walls.length - p.walls.length)).toEqual([0, 1, 3]);
    expect(fair({ ...p, fort: [22, 22] })).toBe(false);
  });
});
