import { describe, expect, it } from 'vitest';
import { RESOURCE_IDS, type ResourceAmounts } from '../config/resources.ts';
import { DAMAGE, PLUNDER } from '../config/raids.ts';
import { deriveEconomy } from '../kingdom/economy.ts';
import { burnLevel, damageFactor, fortRepairQuote, plunderEffect, repairQuote } from './raids.ts';

const amounts = (n: number): ResourceAmounts =>
  Object.fromEntries(RESOURCE_IDS.map((r) => [r, n])) as unknown as ResourceAmounts;

describe('plunder', () => {
  const base = {
    ownerStock: amounts(1000),
    ownerRates: amounts(10),
    attackerRoom: amounts(5000),
    survivors: 100,
    isCapital: true,
  };
  it('takes a share, and a capital gives more than a region', () => {
    const cap = plunderEffect(base);
    const reg = plunderEffect({ ...base, isCapital: false });
    expect(cap.taken.wood).toBe(Math.floor(1000 * PLUNDER.capitalShare));
    expect(reg.taken.wood).toBe(Math.floor(1000 * PLUNDER.regionShare));
    expect(cap.total).toBeGreaterThan(reg.total);
  });
  it('never empties the owner: keeps hours of production, and horses stay', () => {
    const r = plunderEffect({ ...base, ownerStock: amounts(40), ownerRates: amounts(10) });
    expect(r.taken.wood ?? 0).toBeLessThanOrEqual(40 - 10 * PLUNDER.keepHours);
    expect(r.taken.horses).toBeUndefined();
  });
  it('is limited by what the survivors carry and by the attacker storage room', () => {
    expect(plunderEffect({ ...base, survivors: 2 }).total).toBeLessThanOrEqual(2 * PLUNDER.loadPerTroop);
    expect(plunderEffect({ ...base, attackerRoom: amounts(0) }).total).toBe(0);
  });
});

describe('damage', () => {
  it('lowers output but never to zero', () => {
    expect(damageFactor(0)).toBe(1);
    expect(damageFactor(1)).toBeLessThan(1);
    expect(damageFactor(2)).toBeGreaterThan(0);
    expect(damageFactor(99)).toBe(damageFactor(2));
    expect(damageFactor(undefined)).toBe(1);
  });
  it('a big surviving army burns it down, a battered one only scorches', () => {
    expect(burnLevel(18, 20)).toBe(2);
    expect(burnLevel(4, 20)).toBe(1);
  });
  it('the capital keeps a minimum output even with every placed building burned', () => {
    const seed = 'kingdom-x';
    const capital = { id: 'cap', terrain: 'plains' as const, hasIron: false };
    const mk = (damage: number) =>
      ['farm', 'woodcutter', 'quarry', 'mine'].map((type) => ({ regionId: 'cap', type, level: 3, damage }));
    const whole = deriveEconomy([capital], mk(0), undefined, { capitalRegionId: 'cap', seed });
    const burned = deriveEconomy([capital], mk(2), undefined, { capitalRegionId: 'cap', seed });
    for (const r of ['food', 'wood', 'stone', 'iron'] as const) {
      expect(burned.rates[r]).toBeLessThan(whole.rates[r]);
      expect(burned.rates[r]).toBeGreaterThan(0);
    }
    expect(DAMAGE.capitalMinShare).toBeLessThanOrEqual(DAMAGE.outputFactor[2] ?? 1);
  });
});

describe('repair', () => {
  it('costs stone and wood by damage level, and takes time', () => {
    const q1 = repairQuote(1, false);
    const q2 = repairQuote(2, false);
    expect(q1.cost.stone).toBeGreaterThan(0);
    expect(q1.cost.wood).toBeGreaterThan(0);
    expect(q2.cost.stone).toBeGreaterThan(q1.cost.stone ?? 0);
    expect(q2.hours).toBeGreaterThan(q1.hours);
  });
  it('is cheaper and faster for the bottom group (rule 4)', () => {
    const full = repairQuote(2, false);
    const low = repairQuote(2, true);
    expect(low.cost.stone).toBeLessThan(full.cost.stone ?? 0);
    expect(low.hours).toBeLessThan(full.hours);
    expect(low.fullCost).toEqual(full.cost);
  });
  it('a wall costs by the hp it lost', () => {
    expect(fortRepairQuote(900, 900, false).cost.stone ?? 0).toBeLessThanOrEqual(1);
    expect(fortRepairQuote(100, 900, false).cost.stone ?? 0).toBeGreaterThan(
      fortRepairQuote(700, 900, false).cost.stone ?? 0,
    );
  });
});
