import { describe, expect, it } from 'vitest';
import { BeastFight, replayBeastFight } from '../battle/beast/live.ts';
import {
  BeastFinishCommand,
  BeastStartCommand,
  beastHealth,
  beastLandsLost,
  beastReward,
  nextBeastStrength,
  nextBeastTry,
} from './beastEvent.ts';

const HOUR = 3_600_000;
const outcome = (over: object) =>
  nextBeastStrength({
    strength: 1,
    health: 500_000,
    left: 0,
    opensAt: 0,
    closesAt: 24 * HOUR,
    endedAt: 24 * HOUR,
    ...over,
  });

describe('scorpion event', () => {
  it('has health that follows the active players and what she learnt', () => {
    expect(beastHealth(10)).toBe(500_000);
    expect(beastHealth(6)).toBe(300_000);
    expect(beastHealth(6, 1.25)).toBe(375_000);
    // An empty room still meets something.
    expect(beastHealth(0)).toBe(100_000);
  });

  it('comes stronger after a quick defeat and weaker after an easy win, a step at a time', () => {
    expect(nextBeastStrength(null)).toBe(1);
    expect(outcome({ endedAt: 20 * HOUR })).toBe(1.2);
    expect(outcome({ endedAt: 3 * HOUR })).toBe(1.5);
    expect(outcome({ left: 100_000 })).toBe(0.8);
    expect(outcome({ left: 480_000 })).toBe(0.6);
    expect(outcome({ strength: 2.8, endedAt: HOUR })).toBe(3);
    expect(outcome({ strength: 0.5, left: 499_000 })).toBe(0.4);
  });

  it('settles near what a steady group can do, from either side', () => {
    for (const can of [180_000, 420_000, 900_000]) {
      let strength = 1;
      for (let n = 0; n < 8; n++) {
        const health = beastHealth(10, strength);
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
      const near = Math.max(0.4, can / 500_000);
      expect(Math.abs(strength - near)).toBeLessThan(0.03);
    }
  });

  it('gives a try every two hours', () => {
    expect(nextBeastTry(null, 5)).toBeNull();
    expect(nextBeastTry(0, HOUR)).toBe(2 * HOUR);
    expect(nextBeastTry(0, 2 * HOUR)).toBeNull();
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
    const input = {
      units: ['shieldbearer', 'archer', 'cavalry', 'hakim'] as const,
      seed: 'trip',
      health: 500_000,
    };
    const live = new BeastFight(input);
    while (!live.done) {
      if (live.tick % 37 === 0)
        live.order(live.tick % 4, { kind: 'move', x: 40.123456789 + live.tick / 3, y: 250.7 });
      if (live.tick % 90 === 0) live.order(1, { kind: 'skill', at: { x: 199.3, y: 140.1 } });
      if (live.tick % 70 === 0) live.order(0, { kind: 'attack', side: 'front' });
      live.step();
    }
    const sent = BeastFinishCommand.parse(
      JSON.parse(JSON.stringify({ fightId: '00000000-0000-4000-8000-000000000001', orders: live.orders })),
    );
    expect(live.orders.length).toBeGreaterThan(20);
    expect(replayBeastFight(input, sent.orders as typeof live.orders).beast.damage).toBe(
      live.log.beast.damage,
    );
  });

  it('refuses squads and orders that do not exist', () => {
    const units = ['archer', 'archer', 'cavalry', 'hakim'];
    expect(BeastStartCommand.safeParse({ units }).success).toBe(false);
    expect(BeastStartCommand.safeParse({ units: units.slice(1) }).success).toBe(false);
    const orders = (o: unknown) =>
      BeastFinishCommand.safeParse({ fightId: '00000000-0000-4000-8000-000000000001', orders: o }).success;
    expect(orders([[1, 9, { kind: 'skill' }]])).toBe(false);
    expect(orders([[1, 0, { kind: 'win' }]])).toBe(false);
    expect(
      orders([
        [5, 0, { kind: 'skill' }],
        [1, 0, { kind: 'skill' }],
      ]),
    ).toBe(false);
    expect(orders([[1, 0, { kind: 'skill' }]])).toBe(true);
  });
});
