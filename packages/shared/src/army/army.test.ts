import { describe, expect, it } from 'vitest';
import { MIN_MARCH_HOURS } from '../config/season.ts';
import { deriveEconomy } from '../kingdom/economy.ts';
import { addAwakeTime, isTruce } from '../time/truce.ts';
import { armySpeed, findRoute, marchArrival, marchHours, unitTotal } from './march.ts';
import { armyUpkeep, planTraining, populationUsed } from './training.ts';

const HOUR = 3_600_000;
// Cairo is UTC+2 in winter (no DST in January), so local 12:00 = 10:00 UTC.
const noon = Date.UTC(2027, 0, 10, 10, 0);

describe('truce clock', () => {
  it('is 01:00-09:00 Cairo (UTC+2 in January)', () => {
    expect(isTruce(Date.UTC(2027, 0, 9, 22, 59))).toBe(false); // 00:59 local
    expect(isTruce(Date.UTC(2027, 0, 9, 23, 0))).toBe(true); // 01:00 local
    expect(isTruce(Date.UTC(2027, 0, 10, 6, 59))).toBe(true); // 08:59 local
    expect(isTruce(Date.UTC(2027, 0, 10, 7, 0))).toBe(false); // 09:00 local
  });
});

describe('addAwakeTime', () => {
  it('is plain addition in the daytime', () => {
    expect(addAwakeTime(noon, 3 * HOUR)).toBe(noon + 3 * HOUR);
  });
  it('pauses across the night truce', () => {
    // 22:00 local (20:00 UTC) + 5h: 3h reach 01:00, the clock waits until 09:00, then 2h more
    const start = Date.UTC(2027, 0, 10, 20, 0);
    expect(addAwakeTime(start, 5 * HOUR)).toBe(Date.UTC(2027, 0, 11, 9, 0)); // 11:00 local
  });
  it('starts the clock at 09:00 when leaving during the truce', () => {
    const start = Date.UTC(2027, 0, 11, 1, 0); // 03:00 local
    expect(addAwakeTime(start, HOUR)).toBe(Date.UTC(2027, 0, 11, 8, 0)); // 07:00 UTC = 09:00 local; +1h = 10:00 local
  });
  it('lands exactly on the start of the truce without waiting', () => {
    const start = Date.UTC(2027, 0, 10, 20, 0); // 22:00 local
    expect(addAwakeTime(start, 3 * HOUR)).toBe(Date.UTC(2027, 0, 10, 23, 0)); // 01:00 local
  });
});

describe('routes and march time', () => {
  const regions = [
    { id: 'a', terrain: 'plains' },
    { id: 'b', terrain: 'mountain' },
    { id: 'c', terrain: 'plains' },
    { id: 'd', terrain: 'plains' },
  ] as const;
  const edges = [
    { a: 'a', b: 'b', crossesRiver: false },
    { a: 'b', b: 'd', crossesRiver: false },
    { a: 'a', b: 'c', crossesRiver: false },
    { a: 'c', b: 'd', crossesRiver: true },
  ];

  it('finds the cheapest route, counting mountains and rivers as slower', () => {
    // via b: 3.5/0.75 + 3.5 = 8.17h; via c: 3.5 + 3.5/0.8 = 7.875h
    const route = findRoute(regions, edges, 'a', 'd');
    expect(route?.path).toEqual(['a', 'c', 'd']);
    expect(route?.hours).toBeCloseTo(7.875);
  });
  it('returns null when unreachable or unknown', () => {
    expect(findRoute(regions, [], 'a', 'd')).toBeNull();
    expect(findRoute(regions, edges, 'a', 'zzz')).toBeNull();
  });
  it('is deterministic whatever the edge order', () => {
    expect(findRoute(regions, [...edges].reverse(), 'a', 'd')).toEqual(findRoute(regions, edges, 'a', 'd'));
  });
  it('moves at the slowest unit and never under the minimum', () => {
    expect(armySpeed({ spearman: 5, swordsman: 1 })).toBe(0.8);
    expect(armySpeed({})).toBeNull();
    expect(marchHours(3.5, { knight: 10 })).toBe(MIN_MARCH_HOURS);
    expect(marchHours(4, { swordsman: 1 })).toBeCloseTo(5);
    expect(() => marchHours(4, {})).toThrow();
  });
  it('arrival follows the truce clock', () => {
    expect(marchArrival(noon, 3.5, { spearman: 1 })).toBe(noon + 3.5 * HOUR);
  });
  it('counts heads', () => {
    expect(unitTotal({ spearman: 3, archer: 4 })).toBe(7);
  });
});

describe('planTraining', () => {
  const ok = { unit: 'spearman', count: 10, buildingLevel: 1, populationHeadroom: 50 };
  it('prices an order and times it by building level', () => {
    const p = planTraining(ok);
    expect(p).toMatchObject({ ok: true, cost: { wood: 200, food: 300 }, seconds: 600, building: 'barracks' });
    const fast = planTraining({ ...ok, buildingLevel: 3 });
    expect(fast).toMatchObject({ ok: true, seconds: 500 });
  });
  it('rejects bad orders', () => {
    expect(planTraining({ ...ok, unit: 'dragon' })).toEqual({ ok: false, error: 'unit_unavailable' });
    expect(planTraining({ ...ok, unit: 'knight' })).toEqual({ ok: false, error: 'unit_unavailable' });
    expect(planTraining({ ...ok, count: 0 })).toEqual({ ok: false, error: 'bad_count' });
    expect(planTraining({ ...ok, count: 1.5 })).toEqual({ ok: false, error: 'bad_count' });
    expect(planTraining({ ...ok, count: 501 })).toEqual({ ok: false, error: 'bad_count' });
    expect(planTraining({ ...ok, buildingLevel: 0 })).toEqual({ ok: false, error: 'no_training_building' });
    expect(planTraining({ ...ok, populationHeadroom: 9 })).toEqual({
      ok: false,
      error: 'not_enough_population',
    });
  });
});

describe('upkeep', () => {
  it('doubles abroad and lowers net rates but not caps', () => {
    const units = { spearman: 10, archer: 4 };
    expect(populationUsed(units)).toBe(14);
    expect(armyUpkeep(units, false, 2)).toMatchObject({ food: 14, gold: 2 });
    expect(armyUpkeep(units, true, 2)).toMatchObject({ food: 28, gold: 4 });
    const regions = [{ id: 'cap', terrain: 'plains', hasIron: false }] as const;
    const base = deriveEconomy(regions, []);
    const net = deriveEconomy(regions, [], armyUpkeep(units, false, 2));
    expect(net.rates.food).toBe(base.rates.food - 14);
    expect(net.caps).toEqual(base.caps);
  });
});
