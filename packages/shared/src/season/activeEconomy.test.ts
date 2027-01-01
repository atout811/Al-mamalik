import { describe, expect, it } from 'vitest';
import { ACTIVE_ECONOMY } from '../config/activeEconomy.ts';
import { stockCap, zeroStock, type Stockpile } from '../economy/economy.ts';
import { planUpgrade } from '../training/unitLevels.ts';
import { activeLoot, fitStock, seasonIsActiveEconomy, sumStock, upgradeOpensAt } from './activeEconomy.ts';

const stock = (amount: number, cap: number): Stockpile => {
  const one = { amount, cap, ratePerHour: 0, updatedAt: 0 };
  return { food: one, wood: one, stone: one, iron: one, gold: one };
};
const all = (n: number) => ({ food: n, wood: n, stone: n, iron: n, gold: n });

describe('resources that come from playing', () => {
  it('is a flag of the season', () => {
    expect(seasonIsActiveEconomy({ activeEconomy: true })).toBe(true);
    expect(seasonIsActiveEconomy({})).toBe(false);
    expect(seasonIsActiveEconomy(null)).toBe(false);
  });

  it('stores as many units as before in twice the hours', () => {
    for (const levels of [0, 2, 5])
      expect(stockCap(1000 * ACTIVE_ECONOMY.production, levels, true)).toBe(stockCap(1000, levels));
    expect(stockCap(0, 0, true)).toBe(1500);
    expect(stockCap(0, 2, true)).toBe(2000);
  });

  it('asks its own prices for the third and the fourth level', () => {
    const cost = (level: number, active: boolean) => {
      const p = planUpgrade({ combatV6: true, unit: 'shieldbearer', level, running: false, active });
      return p.ok ? sumStock(p.cost) : 0;
    };
    expect(cost(1, true)).toBe(cost(1, false));
    expect(cost(2, true)).toBe(1200);
    expect(cost(3, true)).toBe(7000);
    expect(cost(3, false)).toBe(960);
  });

  it('opens the third level with the pacts and the fourth with the castle', () => {
    const plan = { warAt: 100, castleAt: 200 };
    expect(upgradeOpensAt(2, plan, 0)).toBeNull();
    expect(upgradeOpensAt(3, plan, 0)).toBe(100);
    expect(upgradeOpensAt(3, plan, 100)).toBeNull();
    expect(upgradeOpensAt(4, plan, 100)).toBe(200);
    expect(upgradeOpensAt(4, null, 0)).toBeNull();
    const refused = planUpgrade({
      combatV6: true,
      unit: 'archer',
      level: 2,
      running: false,
      active: true,
      opensAt: 100,
    });
    expect(refused).toEqual({ ok: false, error: 'upgrade_not_open' });
  });

  it('puts in the storehouse what fits and leaves the rest', () => {
    expect(fitStock(stock(900, 1000), { food: 300, gold: 50 }, 0)).toEqual({
      in: { food: 100, gold: 50 },
      over: { food: 200 },
    });
    // Over the cap already: nothing more goes in, and nothing is taken out.
    expect(fitStock(stock(1200, 1000), { food: 10 }, 0)).toEqual({ in: {}, over: { food: 10 } });
  });

  it('never loots more than soldiers carry, a fifth of the stock, or what is left of the day', () => {
    const base = { stock: all(10_000), share: 0.2, soldiers: 100, carried: 0, taken: 0, easy: false };
    expect(sumStock(activeLoot(base))).toBe(1500);
    expect(sumStock(activeLoot({ ...base, carried: 500 }))).toBe(1000);
    expect(sumStock(activeLoot({ ...base, taken: 2600 }))).toBe(400);
    expect(activeLoot({ ...base, taken: 3000 })).toEqual({});
    expect(activeLoot({ ...base, stock: zeroStock() })).toEqual({});
    const poor = { ...base, stock: all(500) };
    expect(sumStock(activeLoot(poor))).toBe(500);
    expect(sumStock(activeLoot({ ...poor, easy: true }))).toBe(250);
  });
});
