import { describe, expect, it } from 'vitest';
import * as scorpion from '../battle/scorpion/index.ts';
import { BEAST } from '../config/beast.ts';
import { toLocal } from '../time/zoned.ts';
import {
  BeastFinishCommand,
  BeastStartCommand,
  beastCoats,
  beastHealth,
  beastLandsLost,
  beastLossShare,
  beastReward,
  beastTries,
  nextBeastStrength,
  planBeasts,
} from './beastEvent.ts';

const HOUR = 3_600_000;
const outcome = (over: object) =>
  nextBeastStrength({
    strength: 1,
    health: 14_000,
    left: 0,
    opensAt: 0,
    closesAt: 24 * HOUR,
    endedAt: 24 * HOUR,
    ...over,
  });

describe('scorpion event', () => {
  it('has health that follows the active players and what she learnt', () => {
    expect(beastHealth('scorpion', 10)).toBe(12_000);
    expect(beastHealth('scorpion', 6)).toBe(7_200);
    expect(beastHealth('scorpion', 6, 1.25)).toBe(9_000);
    expect(beastHealth('rukh', 6)).toBe(6_600);
    // An empty room still meets something.
    expect(beastHealth('scorpion', 0)).toBe(2_400);
  });

  it('comes stronger after a quick defeat and weaker after an easy win, a step at a time', () => {
    expect(nextBeastStrength(null)).toBe(1);
    expect(outcome({ endedAt: 22 * HOUR })).toBe(1.09);
    expect(outcome({ endedAt: 3 * HOUR })).toBe(1.15);
    expect(outcome({ left: 1_400 })).toBe(0.72);
    expect(outcome({ left: 13_400 })).toBe(0.6);
    expect(outcome({ strength: 2.8, endedAt: HOUR })).toBe(3);
    expect(outcome({ strength: 0.5, left: 13_990 })).toBe(0.4);
  });

  it('settles near what a steady group can do, from either side', () => {
    for (const can of [5_000, 11_800, 25_200]) {
      let strength = 1;
      for (let n = 0; n < 8; n++) {
        const health = beastHealth('scorpion', 10, strength);
        const left = Math.max(0, health - can);
        strength = nextBeastStrength({
          strength,
          health,
          left,
          opensAt: 0,
          closesAt: 24 * HOUR,
          endedAt: left ? 24 * HOUR : (24 * HOUR * health) / can,
        });
      }
      const near = Math.max(0.4, can / 12_000);
      expect(strength).toBeGreaterThan(near * 0.79);
      expect(strength).toBeLessThan(near * 1.02);
    }
  });

  it('gives a try every hour and keeps four for whoever was away', () => {
    const at = (starts: number[], now: number) =>
      beastTries(
        0,
        starts.map((h) => h * HOUR),
        now * HOUR,
      );
    expect(at([], 0)).toEqual({ tries: 1, nextAt: HOUR });
    expect(at([0], 0.5)).toEqual({ tries: 0, nextAt: HOUR });
    expect(at([0], 1)).toEqual({ tries: 1, nextAt: 2 * HOUR });
    expect(at([], 2.5)).toEqual({ tries: 3, nextAt: 3 * HOUR });
    expect(at([], 20)).toEqual({ tries: 4, nextAt: null });
    // Full until he goes: the next one is on its way from then.
    expect(at([20.5], 20.5)).toEqual({ tries: 3, nextAt: 21.5 * HOUR });
    expect(at([20.5, 20.6, 20.7, 20.8], 21)).toEqual({ tries: 0, nextAt: 21.5 * HOUR });
    expect(at([20.5, 20.6, 20.7, 20.8], 23.6)).toEqual({ tries: 3, nextAt: 24.5 * HOUR });
  });

  it('comes twice in a week, at eight in the evening, and never so late that the season ends first', () => {
    const start = Date.UTC(2027, 0, 9, 10);
    const week = planBeasts(start, start + 7 * 24 * HOUR);
    expect(week.map((v) => v.kind)).toEqual(['scorpion', 'rukh']);
    expect(week.map((v) => toLocal(v.opensAt))).toMatchObject([
      { day: 11, hour: 20, minute: 0 },
      { day: 13, hour: 20, minute: 0 },
    ]);
    expect(planBeasts(start, start + 4 * 24 * HOUR)).toEqual(week.slice(0, 1));
    expect(planBeasts(start, start + 2 * 24 * HOUR)).toEqual([]);
  });

  it('wears the same coats for the whole season', () => {
    for (const kind of ['scorpion', 'rukh'] as const) {
      expect(beastCoats('a-season', kind)).toEqual(beastCoats('a-season', kind));
      const ways = Array.from({ length: 60 }, (_, i) => JSON.stringify(beastCoats(`season-${i}`, kind)));
      expect(new Set(ways).size).toBe(6);
    }
    for (let i = 0; i < 60; i++)
      expect(beastCoats(`season-${i}`, 'rukh')).not.toEqual(beastCoats(`season-${i}`, 'scorpion'));
  });

  it('takes less from whoever hurt her more', () => {
    // Ten players, 14 000: his part is 1 400.
    expect(beastLossShare(0, 14_000, 10)).toBe(0.5);
    expect(beastLossShare(700, 14_000, 10)).toBeCloseTo(0.3);
    expect(beastLossShare(1_400, 14_000, 10)).toBeCloseTo(0.1);
    expect(beastLossShare(9_000, 14_000, 10)).toBeCloseTo(0.1);
    const lands = Array.from({ length: 10 }, (_, i) => String(i));
    const lost = (damage: number) =>
      beastLandsLost('cap', lands, [], beastLossShare(damage, 14_000, 10)).length;
    expect([0, 700, 1_400].map(lost)).toEqual([5, 3, 1]);
  });

  it('takes half of the taken lands, the furthest first', () => {
    const roads = [
      ['cap', 'a'],
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['cap', 'e'],
    ] as const;
    expect(beastLandsLost('cap', ['a', 'b', 'c', 'd', 'e'], roads)).toEqual(['d', 'c']);
    expect(beastLandsLost('cap', ['a'], roads)).toEqual([]);
    expect(beastLandsLost('cap', [], roads)).toEqual([]);
  });

  it('pays by damage, within limits, and nothing to those who never hurt her', () => {
    expect(beastReward(0, 100, 2)).toBeNull();
    expect(beastReward(50, 100, 2)?.wood).toBe(600);
    expect(beastReward(1, 100, 2)?.wood).toBe(300);
    expect(beastReward(99, 100, 10)?.wood).toBe(1200);
  });

  it('reads a fight back from its orders after a trip through JSON', () => {
    const army = [
      { squad: 'sanad', men: 30 },
      { squad: 'haddam', men: 30 },
      { squad: 'balsam', men: 15 },
      { squad: 'watar', men: 25 },
    ] as const;
    const setup = scorpion.setupOf(army, beastCoats('s', 'scorpion'), 9_000);
    expect(setup.health).toBe(scorpion.DUEL.health);
    for (let seed = 1; seed < 20; seed++) {
      const { hunt, orders } = scorpion.lead(
        setup,
        seed,
        scorpion.HANDS.average,
        scorpion.reads,
        scorpion.seeded(seed + 50),
      );
      const sent = BeastFinishCommand.parse(
        JSON.parse(JSON.stringify({ fightId: '00000000-0000-4000-8000-000000000001', orders })),
      );
      const again = scorpion.replay(setup, seed, sent.orders);
      expect(scorpion.resultOf(again, setup)).toEqual(scorpion.resultOf(hunt, setup));
      expect(again.d).toEqual(hunt.d);
    }
  });

  it('refuses armies and orders that do not exist', () => {
    const may = (army: unknown) => BeastStartCommand.safeParse({ army }).success;
    expect(may([{ squad: 'watar', men: 100 }])).toBe(true);
    expect(may([{ squad: 'watar', men: 99 }])).toBe(false);
    expect(
      may([
        { squad: 'watar', men: 97 },
        { squad: 'sanad', men: 3 },
      ]),
    ).toBe(false);
    expect(
      may([
        { squad: 'watar', men: 50 },
        { squad: 'watar', men: 50 },
      ]),
    ).toBe(false);
    expect(may([{ squad: 'bandit', men: 100 }])).toBe(false);
    const orders = (o: unknown) =>
      BeastFinishCommand.safeParse({ fightId: '00000000-0000-4000-8000-000000000001', orders: o }).success;
    expect(orders([{ do: 'win' }])).toBe(false);
    expect(orders([{ do: 'hit', squad: 'watar', limb: 'head', grades: ['perfect'] }])).toBe(false);
    expect(orders([{ do: 'hit', squad: 'watar', limb: 'tail', grades: ['perfect'] }])).toBe(true);
    expect(orders(Array.from({ length: 40 }, () => ({ do: 'leave' })))).toBe(false);
    expect(BEAST.stored).toBe(4);
  });
});
