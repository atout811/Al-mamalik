import { describe, expect, it } from 'vitest';
import { armyName, canRaiseArmy, ownLandMoveMs, ownLandPath, splitArmyCounts } from './freeArmies.ts';

describe('free armies', () => {
  it('uses the shortest owned road path and rejects foreign shortcuts and disconnected land', () => {
    const own = new Set(['a', 'b', 'c', 'd', 'e']);
    const roads = [
      { a: 'a', b: 'x' },
      { a: 'a', b: 'b' },
      { a: 'x', b: 'd' },
      { a: 'b', b: 'c' },
      { a: 'c', b: 'd' },
    ];
    expect(ownLandPath(own, roads, 'a', 'd')).toEqual(['a', 'b', 'c', 'd']);
    expect(ownLandPath(own, roads, 'a', 'e')).toBeNull();
    expect(ownLandPath(own, roads, 'a', 'x')).toBeNull();
    expect(ownLandPath(own, roads, 'a', 'a')).toBeNull();
  });

  it('scales own-land moves using the slowest unit and applies no truce delay', () => {
    const clock = { speed: 4, truce: true };
    expect(ownLandMoveMs(2, { levy: 1, healer: 1 }, clock)).toBe(1_800_000);
    expect(ownLandMoveMs(1, { levy: 1, catapult: 1 }, clock)).toBe(1_200_000);
    expect(ownLandMoveMs(1, { healer: 0, archer: 1 }, clock)).toBe(900_000);
    expect(ownLandMoveMs(1, {}, clock)).toBeNull();
  });

  it('validates the cap, splits and names', () => {
    expect(canRaiseArmy(2)).toBe(true);
    expect(canRaiseArmy(3)).toBe(true);
    expect(canRaiseArmy(20)).toBe(true);
    expect(splitArmyCounts({ levy: 10, archer: 1 }, { levy: 3 })).toEqual({
      detached: { levy: 3 },
      remaining: { levy: 7, archer: 1 },
    });
    for (const levy of [0, -1, 0.5, 10, 11]) expect(splitArmyCounts({ levy: 10 }, { levy })).toBeNull();
    expect(armyName('  الحرس   الأول!  ')).toBe('الحرس الأول');
    expect(armyName('!!!')).toBeNull();
    expect(armyName('x'.repeat(33))).toBeNull();
  });
});
